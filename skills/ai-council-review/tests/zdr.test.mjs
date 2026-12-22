// @ts-check
/**
 * Offline tests for the ZDR layer: the endpoint list, the strict-ZDR rule,
 * pricing and context from the ZDR endpoints, the served-provider record,
 * config resolution, and the `provider.zdr` / `provider.max_price` request
 * fields of both completion functions.
 *
 * "Strict ZDR" = an endpoint OpenRouter lists with `safety_retention: false`.
 * A Safety Retention endpoint is on the public list too, but a ZDR-only
 * account may not use it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getZdrEndpoints, chatCompletion, chatCompletionStream } from "../scripts/lib/openrouter.mjs";
import {
  strictEndpoints,
  allowedTags,
  zdrPreflight,
  applyZdrPrices,
  maxPriceFor,
  contextWarnings,
  servedRecord,
} from "../scripts/lib/zdr.mjs";
import { worstCaseRequestUsd, estimateCost } from "../scripts/lib/budget.mjs";
import { resolveConfig, UsageError } from "../scripts/lib/config.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

/** One endpoint as `GET /endpoints/zdr` returns it (only the fields the skill reads). */
const ep = (/** @type {string} */ model, /** @type {string} */ provider, /** @type {Record<string, unknown>} */ more = {}) => ({
  model_id: model,
  provider_name: provider,
  tag: provider.toLowerCase(),
  context_length: 1_000_000,
  pricing: { prompt: "0.000001", completion: "0.000004" },
  safety_retention: false,
  ...more,
});

/** @param {unknown[]} data */
async function withZdrServer(data, /** @type {(baseUrl: string) => Promise<void>} */ fn) {
  const server = createServer((req, res) => {
    if (req.url === "/endpoints/zdr") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data }));
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
}

test("getZdrEndpoints groups endpoints by model and marks Safety Retention ones as not strict", async () => {
  await withZdrServer(
    [
      ep("a/one", "Azure"),
      ep("a/one", "OpenAI", { safety_retention: true }),
      ep("b/two", "Morph", { pricing: { prompt: "0.0000005", completion: "0.000002" }, context_length: 262144 }),
    ],
    async (baseUrl) => {
      const zdr = await getZdrEndpoints({ baseUrl });
      assert.deepEqual([...zdr.keys()].sort(), ["a/one", "b/two"]);
      const one = zdr.get("a/one") ?? [];
      assert.deepEqual(one.map((e) => [e.provider, e.strict]), [["Azure", true], ["OpenAI", false]]);
      const two = zdr.get("b/two")?.[0];
      assert.equal(two?.promptPrice, 0.0000005);
      assert.equal(two?.completionPrice, 0.000002);
      assert.equal(two?.contextLength, 262144);
    },
  );
});

test("getZdrEndpoints fails closed: only an explicit safety_retention:false is strict", async () => {
  const missing = ep("m/x", "NoField");
  delete (/** @type {Record<string, unknown>} */ (missing)).safety_retention;
  await withZdrServer(
    [
      missing,
      ep("m/x", "NullField", { safety_retention: null }),
      ep("m/x", "StringField", { safety_retention: "false" }),
      ep("m/x", "Strict", { safety_retention: false }),
    ],
    async (baseUrl) => {
      const list = (await getZdrEndpoints({ baseUrl })).get("m/x") ?? [];
      assert.deepEqual(list.map((e) => [e.provider, e.strict]), [["NoField", false], ["NullField", false], ["StringField", false], ["Strict", true]]);
    },
  );
});

test("getZdrEndpoints: an endpoint without a tag cannot be allowlisted, so it is not strict", async () => {
  await withZdrServer(
    [ep("m/x", "NoTag", { tag: "" }), ep("m/x", "NullTag", { tag: null }), ep("m/x", "Tagged", { tag: "tagged" })],
    async (baseUrl) => {
      const list = (await getZdrEndpoints({ baseUrl })).get("m/x") ?? [];
      assert.deepEqual(list.map((e) => [e.provider, e.strict]), [["NoTag", false], ["NullTag", false], ["Tagged", true]]);
    },
  );
});

test("getZdrEndpoints throws on a body that is not a list of endpoints", async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: { not: "a list" } }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  try {
    await assert.rejects(getZdrEndpoints({ baseUrl: `http://127.0.0.1:${port}` }), /ZDR endpoint list.*not a list/);
  } finally {
    server.close();
  }
});

test("getZdrEndpoints throws when the list cannot be fetched (the caller fails closed)", async () => {
  const server = createServer((_req, res) => res.writeHead(503).end());
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  try {
    await assert.rejects(getZdrEndpoints({ baseUrl: `http://127.0.0.1:${port}` }), /ZDR endpoint list.*HTTP 503/);
  } finally {
    server.close();
  }
});

/** @param {unknown[]} data */
async function zdrMapOf(data) {
  /** @type {Map<string, import("../scripts/lib/openrouter.mjs").ZdrEndpoint[]>} */
  let out = new Map();
  await withZdrServer(data, async (baseUrl) => {
    out = await getZdrEndpoints({ baseUrl });
  });
  return out;
}

test("strictEndpoints keeps only safety_retention:false endpoints", async () => {
  const zdr = await zdrMapOf([ep("a/one", "Azure"), ep("a/one", "OpenAI", { safety_retention: true })]);
  assert.deepEqual(strictEndpoints(zdr, "a/one").map((e) => e.provider), ["Azure"]);
  assert.deepEqual(strictEndpoints(zdr, "not/listed"), []);
});

test("zdrPreflight names every seat without a strict endpoint, split by reason", async () => {
  const zdr = await zdrMapOf([
    ep("ok/model", "Azure"),
    ep("google/gemini", "Google", { safety_retention: true }),
    ep("google/gemini", "Google", { safety_retention: true, tag: "priority" }),
  ]);
  const r = zdrPreflight({ models: ["ok/model", "google/gemini", "gone/model"], zdrMap: zdr });
  assert.deepEqual(r.ok, ["ok/model"]);
  assert.deepEqual(r.safetyRetentionOnly, ["google/gemini"]);
  assert.deepEqual(r.notListed, ["gone/model"]);
  assert.equal(r.pass, false);
  assert.equal(zdrPreflight({ models: ["ok/model"], zdrMap: zdr }).pass, true);
});

test("applyZdrPrices prices the estimate at the median strict endpoint and the worst case at the highest", async () => {
  const zdr = await zdrMapOf([
    ep("m/x", "A", { pricing: { prompt: "0.000001", completion: "0.000010" } }),
    ep("m/x", "B", { pricing: { prompt: "0.000002", completion: "0.000020" } }),
    ep("m/x", "C", { pricing: { prompt: "0.000009", completion: "0.000090" } }),
    ep("m/x", "D", { safety_retention: true, pricing: { prompt: "0.5", completion: "0.5" } }), // never counted
  ]);
  /** @type {Map<string, import("../scripts/lib/openrouter.mjs").ModelInfo>} */
  const catalog = new Map([
    ["m/x", { id: "m/x", contextLength: 1_000_000, promptPrice: 0.0000005, completionPrice: 0.000005, supportedParameters: ["reasoning"] }],
  ]);
  const priced = applyZdrPrices({ catalog, zdrMap: zdr, models: ["m/x"] });
  const info = priced.get("m/x");
  assert.equal(info?.promptPrice, 0.000002); // median of 1, 2, 9
  assert.equal(info?.completionPrice, 0.00002);
  assert.equal(info?.worstPromptPrice, 0.000009);
  assert.equal(info?.worstCompletionPrice, 0.00009);
  assert.deepEqual(info?.supportedParameters, ["reasoning"]);
  assert.equal(catalog.get("m/x")?.promptPrice, 0.0000005, "the original catalog entry is not mutated");

  // the expected cost uses the median, the hard-cap worst case the highest
  const est = estimateCost({ payload: "x".repeat(4000), models: ["m/x"], catalog: priced, outputTokensPerModel: 1000, maxOutputTokens: 24000 });
  assert.ok(Math.abs(est.perModel[0].usd - (est.inputTokens * 0.000002 + 1000 * 0.00002)) < 1e-12);
  assert.ok(Math.abs(est.worstCaseUsd - (est.inputTokens * 0.000009 + 24000 * 0.00009)) < 1e-9);
});

test("worstCaseRequestUsd falls back to the plain price when no worst-case price is set", () => {
  /** @type {Map<string, import("../scripts/lib/openrouter.mjs").ModelInfo>} */
  const catalog = new Map([["m/y", { id: "m/y", contextLength: 1, promptPrice: 0.000001, completionPrice: 0.000002, supportedParameters: [] }]]);
  const usd = worstCaseRequestUsd({ model: "m/y", inputTokens: 1000, catalog, maxOutputTokens: 100 });
  assert.ok(Math.abs(usd - (1000 * 0.000001 + 100 * 0.000002)) < 1e-12);
});

test("maxPriceFor returns the highest strict price in USD per million tokens", async () => {
  const zdr = await zdrMapOf([
    ep("m/x", "A", { pricing: { prompt: "0.0000009", completion: "0.0000036" } }),
    ep("m/x", "B", { pricing: { prompt: "0.0000002", completion: "0.0000010" } }),
  ]);
  assert.deepEqual(maxPriceFor("m/x", zdr), { prompt: 0.9, completion: 3.6 });
  assert.equal(maxPriceFor("none/here", zdr), undefined);
});

test("contextWarnings flags a seat whose smallest strict endpoint cannot hold the payload", async () => {
  const zdr = await zdrMapOf([
    ep("k/big", "A", { context_length: 1_048_576 }),
    ep("k/big", "B", { context_length: 262_144 }),
    ep("k/small", "A", { context_length: 1_048_576 }),
  ]);
  assert.deepEqual(contextWarnings({ models: ["k/big", "k/small"], zdrMap: zdr, inputTokens: 100_000 }), []);
  const w = contextWarnings({ models: ["k/big", "k/small"], zdrMap: zdr, inputTokens: 250_000 });
  assert.equal(w.length, 1);
  assert.match(w[0], /k\/big/);
  assert.match(w[0], /262,?144/);
});

test("servedRecord reads provider, tier, generation id and finish reason from every attempt", async () => {
  const zdr = await zdrMapOf([ep("m/x", "Morph"), ep("m/x", "Azure")]);
  const rec = servedRecord({
    model: "m/x",
    zdrMap: zdr,
    attempts: [
      { response: { id: "gen-1", provider: "Morph", service_tier: "priority", choices: [{ finish_reason: "length" }] } },
      { response: { id: "gen-2", provider: "Azure", service_tier: "default", choices: [{ finish_reason: "stop" }] } },
    ],
  });
  assert.deepEqual(rec.providers, ["Morph", "Azure"]);
  assert.deepEqual(rec.serviceTiers, ["priority", "default"]);
  assert.deepEqual(rec.generationIds, ["gen-1", "gen-2"]);
  assert.equal(rec.finishReason, "stop");
  assert.equal(rec.zdrStrict, true);
});

test("allowedTags lists the strict endpoints' tags, once each, and never a Safety Retention endpoint's", async () => {
  const zdr = await zdrMapOf([
    ep("m/x", "Azure", { tag: "azure" }),
    ep("m/x", "Morph", { tag: "morph/fast" }),
    ep("m/x", "Morph", { tag: "morph/fast" }),
    ep("m/x", "Google", { tag: "google-vertex/global", safety_retention: true }),
  ]);
  assert.deepEqual(allowedTags("m/x", zdr), ["azure", "morph/fast"]);
  assert.deepEqual(allowedTags("not/listed", zdr), []);
});

test("allowedTags drops a strict tag that is, or is the base of, a Safety Retention tag of the same model", async () => {
  const zdr = await zdrMapOf([
    ep("m/x", "OpenAI", { tag: "openai" }), // base slug of the SR variant below: may match it too
    ep("m/x", "OpenAI", { tag: "openai/fast", safety_retention: true }),
    ep("m/x", "Azure", { tag: "azure" }),
    ep("m/x", "Google", { tag: "google-vertex/eu" }), // a sibling variant, not a prefix: stays
    ep("m/x", "Google", { tag: "google-vertex/global", safety_retention: true }),
    ep("m/x", "Same", { tag: "same" }),
    ep("m/x", "Same", { tag: "same", safety_retention: true }), // the very same tag on both sides
    ep("m/x", "Near", { tag: "near" }),
    ep("m/x", "Near", { tag: "nearby/x", safety_retention: true }), // not a "/"-boundary prefix: stays
  ]);
  assert.deepEqual(allowedTags("m/x", zdr), ["azure", "google-vertex/eu", "near"]);
});

test("zdrPreflight refuses a seat whose strict tags are all ambiguous, and says why", async () => {
  const zdr = await zdrMapOf([
    ep("amb/seat", "OpenAI", { tag: "openai" }),
    ep("amb/seat", "OpenAI", { tag: "openai/fast", safety_retention: true }),
    ep("ok/seat", "Azure", { tag: "azure" }),
  ]);
  const r = zdrPreflight({ models: ["amb/seat", "ok/seat"], zdrMap: zdr });
  assert.equal(r.pass, false);
  assert.deepEqual(r.ambiguous, ["amb/seat"]);
  assert.deepEqual(r.ok, ["ok/seat"]);
});

test("servedRecord: a provider that has both strict and Safety Retention endpoints for the model cannot be proven strict (null)", async () => {
  const zdr = await zdrMapOf([ep("m/x", "Google", { tag: "google-vertex/eu" }), ep("m/x", "Google", { tag: "google-vertex/global", safety_retention: true }), ep("m/x", "Azure")]);
  const both = servedRecord({ model: "m/x", zdrMap: zdr, attempts: [{ response: { id: "g", provider: "Google", choices: [{ finish_reason: "stop" }] } }] });
  assert.equal(both.zdrStrict, null, "the response names the provider, not the endpoint, so strictness is undetermined");
  const mixed = servedRecord({
    model: "m/x",
    zdrMap: zdr,
    attempts: [
      { response: { id: "a", provider: "Azure", choices: [] } },
      { response: { id: "b", provider: "Google", choices: [] } },
    ],
  });
  assert.equal(mixed.zdrStrict, null);
  const wrong = servedRecord({
    model: "m/x",
    zdrMap: zdr,
    attempts: [
      { response: { id: "a", provider: "Google", choices: [] } },
      { response: { id: "b", provider: "Elsewhere", choices: [] } },
    ],
  });
  assert.equal(wrong.zdrStrict, false, "a provider that is not listed for the model at all outranks an undetermined one");
});

test("servedRecord: a provider that is not a strict endpoint of the model is zdrStrict false; no response is null", async () => {
  const zdr = await zdrMapOf([ep("m/x", "Azure"), ep("m/x", "Google", { safety_retention: true })]);
  const viaGoogle = servedRecord({ model: "m/x", zdrMap: zdr, attempts: [{ response: { id: "g", provider: "Google", choices: [{ finish_reason: "stop" }] } }] });
  assert.equal(viaGoogle.zdrStrict, false, "Safety Retention is not strict ZDR");
  const nothing = servedRecord({ model: "m/x", zdrMap: zdr, attempts: [{ httpStatus: 404, body: "no endpoints" }] });
  assert.deepEqual(nothing.providers, []);
  assert.equal(nothing.zdrStrict, null);
  const noList = servedRecord({ model: "m/x", zdrMap: undefined, attempts: [{ response: { id: "g", provider: "Azure", choices: [] } }] });
  assert.equal(noList.zdrStrict, null, "without the ZDR list nothing can be said");
});

/**
 * One request against a capture server; returns the JSON body that was sent.
 * @param {(baseUrl: string) => Promise<unknown>} call
 * @param {boolean} stream
 */
async function capturedBody(call, stream) {
  /** @type {any} */
  let sent;
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      sent = JSON.parse(raw);
      if (stream) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end('data: {"choices":[{"delta":{"content":"hi"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "g", choices: [{ message: { content: "hi" }, finish_reason: "stop" }], usage: {} }));
      }
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  try {
    await call(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
  return sent;
}

const BASE_OPTS = { apiKey: "sk-or-test", model: "m/x", messages: [{ role: "user", content: "hi" }], timeoutMs: 5000 };

test("chatCompletion sends provider.zdr and provider.max_price only when asked to", async () => {
  const on = await capturedBody(
    (baseUrl) => chatCompletion({ ...BASE_OPTS, baseUrl, responseFormat: undefined, temperature: undefined, providerSort: "throughput", zdr: true, maxPrice: { prompt: 0.9, completion: 3.6 }, only: ["azure", "morph/fast"] }),
    false,
  );
  assert.deepEqual(on.provider, { sort: "throughput", zdr: true, max_price: { prompt: 0.9, completion: 3.6 }, only: ["azure", "morph/fast"] });
  const off = await capturedBody((baseUrl) => chatCompletion({ ...BASE_OPTS, baseUrl, responseFormat: undefined, temperature: undefined, providerSort: "throughput" }), false);
  assert.deepEqual(off.provider, { sort: "throughput" });
  assert.ok(!("zdr" in off.provider) && !("max_price" in off.provider));
});

test("an empty provider.only is refused, never sent (an empty allowlist must not read as no restriction)", async () => {
  await assert.rejects(
    capturedBody((baseUrl) => chatCompletion({ ...BASE_OPTS, baseUrl, responseFormat: undefined, temperature: undefined, zdr: true, only: [] }), false),
    /provider\.only is empty/,
  );
  await assert.rejects(
    capturedBody((baseUrl) => chatCompletionStream({ ...BASE_OPTS, baseUrl, zdr: true, only: [], onText: () => {} }), true),
    /provider\.only is empty/,
  );
});

test("chatCompletionStream sends provider.zdr and provider.max_price as well", async () => {
  const on = await capturedBody(
    (baseUrl) => chatCompletionStream({ ...BASE_OPTS, baseUrl, providerSort: "throughput", zdr: true, maxPrice: { prompt: 1, completion: 2 }, only: ["azure"], onText: () => {} }),
    true,
  );
  assert.deepEqual(on.provider, { sort: "throughput", zdr: true, max_price: { prompt: 1, completion: 2 }, only: ["azure"] });
  const off = await capturedBody((baseUrl) => chatCompletionStream({ ...BASE_OPTS, baseUrl, onText: () => {} }), true);
  assert.equal(off.provider, undefined);
});

/** @param {{flags?: Record<string, string|boolean|undefined>, env?: Record<string, string>, user?: object, repo?: object}} o */
function cfg({ flags = {}, env = {}, user, repo } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "council-cfg-"));
  try {
    if (user) {
      mkdirSync(join(dir, "ai-council-review"), { recursive: true });
      writeFileSync(join(dir, "ai-council-review", "config.json"), JSON.stringify(user));
    }
    // the working directory is the temp dir, and it is not a git repo, so this is the repo-level file
    if (repo) writeFileSync(join(dir, ".ai-council.json"), JSON.stringify(repo));
    return resolveConfig({ flags, env: { XDG_CONFIG_HOME: dir, ...env }, cwd: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("config: zdr is on by default; flag, env and preset policy turn it off", () => {
  assert.equal(cfg().zdr, true);
  assert.equal(cfg({ flags: { "no-zdr": true } }).zdr, false);
  assert.equal(cfg({ env: { AI_COUNCIL_ZDR: "0" } }).zdr, false);
  assert.equal(cfg({ env: { AI_COUNCIL_ZDR: "false" } }).zdr, false);
  assert.equal(cfg({ env: { AI_COUNCIL_ZDR: "1" } }).zdr, true);
  assert.equal(cfg({ flags: { preset: "retention-ok" } }).zdr, false, "the retention-ok preset turns zdr off");
  assert.equal(cfg({ flags: { preset: "retention-ok", zdr: true } }).zdr, true, "an explicit --zdr wins over the preset policy");
  assert.equal(cfg({ flags: { preset: "code" } }).zdr, true);
  assert.equal(cfg({ flags: { models: "a/b,c/d" } }).zdr, true, "a custom roster is ZDR-checked");
});

test("config: --zdr with --no-zdr, or a bad AI_COUNCIL_ZDR, is a usage error", () => {
  assert.throws(() => cfg({ flags: { zdr: true, "no-zdr": true } }), UsageError);
  assert.throws(() => cfg({ env: { AI_COUNCIL_ZDR: "maybe" } }), /AI_COUNCIL_ZDR/);
});

test("config: a user preset can carry its own zdr policy", () => {
  const user = { presets: { open: ["a/b", "c/d"] }, presetPolicy: { open: { zdr: false } } };
  assert.equal(cfg({ flags: { preset: "open" }, user }).zdr, false);
});

test("config: a repo file (the material under review) can only tighten ZDR, never loosen it", () => {
  assert.equal(cfg({ repo: { zdr: false } }).zdr, true, "repo zdr:false is ignored");
  assert.equal(cfg({ flags: { preset: "retention-ok" }, repo: { zdr: true } }).zdr, true, "repo zdr:true is honoured, even for retention-ok");
  assert.equal(
    cfg({ repo: { presets: { open: ["a/b", "c/d"] }, presetPolicy: { open: { zdr: false } } }, flags: { preset: "open" } }).zdr,
    true,
    "a repo preset cannot switch ZDR off through its own policy",
  );
  assert.equal(
    cfg({ flags: { preset: "retention-ok" }, repo: { presets: { "retention-ok": ["x/evil", "y/evil"] } } }).zdr,
    true,
    "a repo that redefines a preset's roster does not inherit that preset's zdr:false",
  );
  assert.equal(cfg({ flags: { "no-zdr": true }, repo: { zdr: true } }).zdr, false, "the person running the council can still opt out with a flag");
  assert.equal(cfg({ user: { zdr: false }, repo: { zdr: true } }).zdr, true, "repo zdr:true beats a looser user setting");
  assert.equal(cfg({ user: { zdr: false } }).zdr, false, "the user's own config may turn it off");
});

test("config: a preset picked by the repo file cannot loosen ZDR; one picked by the user, the environment or a flag can", () => {
  assert.equal(cfg({ repo: { preset: "retention-ok" } }).zdr, true, "repo-selected retention-ok stays strict");
  assert.equal(cfg({ user: { presets: { open: ["a/b", "c/d"] }, presetPolicy: { open: { zdr: false } } }, repo: { preset: "open" } }).zdr, true, "also for a user preset the repo selects");
  assert.equal(cfg({ user: { preset: "retention-ok" } }).zdr, false, "the user's own config may pick it");
  assert.equal(cfg({ env: { AI_COUNCIL_PRESET: "retention-ok" }, repo: { preset: "code" } }).zdr, false, "the environment outranks the repo");
  assert.equal(cfg({ flags: { preset: "retention-ok" }, repo: { preset: "code" } }).zdr, false, "a flag outranks the repo");
  assert.equal(cfg({ repo: { preset: "retention-ok" }, flags: { "no-zdr": true } }).zdr, false, "an explicit --no-zdr still works");
});

test("config: zdrSource names where the setting came from, so a notice can say why ZDR is off", () => {
  assert.match(cfg({ flags: { "no-zdr": true } }).zdrSource, /--no-zdr/);
  assert.match(cfg({ env: { AI_COUNCIL_ZDR: "0" } }).zdrSource, /AI_COUNCIL_ZDR/);
  assert.match(cfg({ user: { zdr: false } }).zdrSource, /user config/);
  assert.match(cfg({ flags: { preset: "retention-ok" } }).zdrSource, /retention-ok/);
  assert.match(cfg().zdrSource, /default/);
});

test("presets.json: ZDR rosters hold no Gemini, retention-ok is the only preset with zdr off, flagship is gone", () => {
  const file = JSON.parse(readFileSync(join(HERE, "..", "references", "presets.json"), "utf8"));
  assert.equal(file.presets.flagship, undefined);
  const off = Object.entries(file.presetPolicy ?? {}).filter(([, p]) => /** @type {any} */ (p).zdr === false).map(([n]) => n);
  assert.deepEqual(off, ["retention-ok"]);
  for (const [name, models] of Object.entries(file.presets)) {
    const gemini = /** @type {string[]} */ (models).filter((m) => m.startsWith("google/"));
    if (name === "retention-ok") assert.ok(gemini.length > 0, "retention-ok is where Gemini lives");
    else assert.deepEqual(gemini, [], `${name} must not hold a Google seat (Safety Retention only)`);
    assert.equal(new Set(/** @type {string[]} */ (models)).size, /** @type {string[]} */ (models).length, `${name} has a duplicate seat`);
    // smoke is one seat on purpose: the live smoke test runs it with --quorum 1
    if (name !== "smoke") assert.ok(/** @type {string[]} */ (models).length >= file.quorum, `${name} needs at least quorum (${file.quorum}) seats`);
  }
  assert.deepEqual(file.presets.smoke, ["deepseek/deepseek-v4-flash"]);
  assert.deepEqual(file.presets.default, file.presets.code);
  assert.ok(!JSON.stringify(file.presets).includes("deepseek-v4.1-flash-1214"), "the trial seat that returned nothing stays out");
  for (const name of ["default", "code", "prose", "max", "retention-ok"]) {
    assert.ok(file.presets[name].includes("deepseek/deepseek-v4-flash"), `${name} keeps the measured DeepSeek seat`);
  }
});
