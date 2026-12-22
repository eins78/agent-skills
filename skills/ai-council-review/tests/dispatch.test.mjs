// @ts-check
/**
 * End-to-end dispatch tests against a mock OpenRouter server (node:http).
 * council.mjs is spawned as a child process — the same way agents run it —
 * with OPENROUTER_BASE_URL pointed at the mock, the council's own
 * AI_COUNCIL_OPENROUTER_API_KEY supplying the key, and XDG_* dirs isolated.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { estimateTokens } from "../scripts/lib/budget.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "..", "scripts", "council.mjs");
const DIFF = join(HERE, "fixtures", "tiny-diff.patch");
const TEST_KEY = "sk-or-test-SECRET-DO-NOT-PRINT";

const MOCK_MODELS = ["mock/alpha", "mock/beta", "mock/gamma", "mock/delta"];

/** A valid review body models return. */
const REVIEW_JSON = JSON.stringify({
  verdict: "request_changes",
  summary: "Assignment bug.",
  findings: [
    {
      location: { file: "src/greet.js", lines: [2, 2] },
      severity: "major",
      category: "correctness",
      title: "Assignment in condition",
      description: "name = \"\" assigns.",
      confidence: "high",
    },
  ],
});

/**
 * @typedef {(model: string, hitCount: number) => {status?: number, body?: string, content?: string, cost?: number, delayMs?: number, rawBody?: string, finishReason?: string, usage?: Record<string, unknown>, provider?: string}} Behavior
 */

/**
 * One endpoint of the mock ZDR list (`GET /endpoints/zdr`): strict ZDR unless
 * `safety_retention: true` is passed.
 * @param {string} model
 * @param {string} provider
 * @param {Record<string, unknown>} [more]
 */
const zdrEp = (model, provider, more = {}) => ({
  model_id: model,
  provider_name: provider,
  tag: provider.toLowerCase(),
  context_length: 100000,
  pricing: model === "mock/free" ? { prompt: "0", completion: "0" } : { prompt: "0.000001", completion: "0.000002" },
  safety_retention: false,
  ...more,
});
/** Every mock model has one strict endpoint, served by "MockCloud" (what the mock completion reports). */
const defaultZdr = () => [...MOCK_MODELS, "mock/free", "mock/nolimit"].map((id) => zdrEp(id, "MockCloud"));

/** @type {ReturnType<typeof createServer>} */
let server;
/** @type {string} */
let baseUrl;
/** @type {Behavior} */
let behavior = () => ({});
/** @type {Map<string, number>} */
let completionHits = new Map();
let modelsHits = 0;
let zdrHits = 0;
/** What the mock ZDR list returns; a test that changes it restores `defaultZdr` itself. */
let zdrEndpoints = defaultZdr;
let zdrStatus = 200;
/** @type {((raw: string) => void) | undefined} */
let captureBody;
/** @type {((auth: string) => void) | undefined} */
let captureAuth;

before(async () => {
  server = createServer((req, res) => {
    if (req.method === "GET" && req.url === "/endpoints/zdr") {
      zdrHits++;
      if (zdrStatus !== 200) {
        res.writeHead(zdrStatus).end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: zdrEndpoints() }));
      return;
    }
    if (req.method === "GET" && req.url === "/models") {
      modelsHits++;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          data: [
            ...MOCK_MODELS.map((id, i) => ({
              id,
              context_length: 100000,
              pricing: { prompt: "0.000001", completion: "0.000002" },
              // alpha/gamma take the structured path and advertise reasoning support;
              // beta/delta take the prompt-enforced path and do NOT support reasoning.
              supported_parameters: i % 2 === 0 ? ["response_format", "temperature", "reasoning"] : ["temperature"],
            })),
            // zero-priced model (like OpenRouter ":free" variants) for the unpriced-gate test
            {
              id: "mock/free",
              context_length: 100000,
              pricing: { prompt: "0", completion: "0" },
              supported_parameters: ["temperature"],
            },
            // catalog entry without context metadata (happens on OpenRouter)
            {
              id: "mock/nolimit",
              context_length: 0,
              pricing: { prompt: "0.000001", completion: "0.000002" },
              supported_parameters: ["temperature"],
            },
          ],
        }),
      );
      return;
    }
    if (req.method === "POST" && req.url === "/chat/completions") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        captureBody?.(raw);
        captureAuth?.(String(req.headers.authorization ?? ""));
        const model = String(JSON.parse(raw).model);
        const hits = (completionHits.get(model) ?? 0) + 1;
        completionHits.set(model, hits);
        const b = behavior(model, hits);
        res.on("error", () => {}); // client may abort (timeout test) — never crash the shared server
        const respond = () => {
          if (res.destroyed || res.writableEnded || req.socket.destroyed) return;
          if (b.status && b.status !== 200) {
            res.writeHead(b.status, { "content-type": "application/json" });
            res.end(b.body ?? JSON.stringify({ error: { message: `mock ${b.status}` } }));
            return;
          }
          if (b.rawBody !== undefined) {
            res.writeHead(200, { "content-type": "text/html" });
            res.end(b.rawBody);
            return;
          }
          res.writeHead(200, { "content-type": "application/json" });
          // Echo model/provider like the real OpenRouter API — the response
          // body itself is an anonymization-leak vector the tests must cover.
          res.end(
            JSON.stringify({
              id: "gen-mock",
              model,
              provider: b.provider ?? "MockCloud",
              choices: [{ message: { role: "assistant", content: b.content ?? REVIEW_JSON }, finish_reason: b.finishReason ?? "stop" }],
              usage: { prompt_tokens: 100, completion_tokens: 50, cost: b.cost ?? 0.01, ...b.usage },
            }),
          );
        };
        if (b.delayMs) setTimeout(respond, b.delayMs);
        else respond();
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const address = /** @type {import("node:net").AddressInfo} */ (server.address());
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(() => server.close());

/**
 * Async spawn — NOT spawnSync: the mock server lives in this process, and a
 * blocked event loop could never answer the child (deadlock until timeout).
 *
 * @param {string[]} args
 * @param {Record<string, string>} [envOverrides]
 * @param {string} [cwd] working directory override (defaults to a fresh tmpdir)
 */
function runCli(args, envOverrides = {}, cwd) {
  const home = mkdtempSync(join(tmpdir(), "council-test-"));
  modelsHits = 0;
  zdrHits = 0;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: cwd ?? home,
      env: {
        PATH: process.env.PATH,
        OPENROUTER_BASE_URL: baseUrl,
        AI_COUNCIL_OPENROUTER_API_KEY: TEST_KEY,
        XDG_STATE_HOME: join(home, "state"),
        XDG_CONFIG_HOME: join(home, "config"),
        COUNCIL_RETRY_BACKOFF_MS: "10",
        ...envOverrides,
      },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const killer = setTimeout(() => child.kill("SIGKILL"), 30_000);
    child.on("error", reject);
    child.on("close", (status) => {
      clearTimeout(killer);
      resolve({
        status,
        stdout,
        stderr,
        runDir: stdout.match(/^RUN_DIR=(.+)$/m)?.[1],
        output: `${stdout}\n${stderr}`,
        cleanup: () => rmSync(home, { recursive: true, force: true }),
      });
    });
  });
}

const REVIEW_ARGS = ["review", "--input-file", DIFF, "--no-context", "--models", MOCK_MODELS.join(",")];

/**
 * Read the anonymization key written by dispatch: label → model slug.
 * @param {string} runDir
 * @returns {Record<string, string>}
 */
const rosterKey = (runDir) => JSON.parse(readFileSync(join(runDir, "roster-key.json"), "utf8"));

/** @param {string} runDir @param {string} model */
function labelOf(runDir, model) {
  const entry = Object.entries(rosterKey(runDir)).find(([, m]) => m === model);
  assert.ok(entry, `roster-key.json must map a label to ${model}`);
  return entry[0];
}

test("happy path: 4/4 deliver, cost aggregated, clusters written, exit 0", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  assert.ok(r.runDir, "RUN_DIR line must be printed");
  const manifest = JSON.parse(readFileSync(join(String(r.runDir), "manifest.json"), "utf8"));
  assert.equal(Object.values(manifest.members).filter((m) => /** @type {any} */ (m).status === "ok").length, 4);
  assert.ok(Math.abs(manifest.actualUsd - 0.04) < 1e-9, "usage.cost summed across members");
  assert.equal(manifest.degraded, false);
  assert.ok(existsSync(join(String(r.runDir), "clusters.json")));
  assert.ok(existsSync(join(String(r.runDir), "raw", `${labelOf(String(r.runDir), "mock/alpha")}.json`)));
  r.cleanup();
});

test("anonymization: synthesis inputs carry member labels, identities only in roster-key.json", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  const runDir = String(r.runDir);

  // roster-key.json maps labels to exactly the dispatched roster.
  const key = rosterKey(runDir);
  assert.deepEqual(Object.values(key).sort(), [...MOCK_MODELS].sort());
  assert.ok(Object.keys(key).every((l) => /^member-[A-Z]$/.test(l)), `labels look anonymous: ${Object.keys(key)}`);

  // The synthesis inputs (manifest members, reviews/, clusters.json) must not
  // name models — an LLM synthesizer with brand/self-preference bias reads these.
  const manifest = JSON.parse(readFileSync(join(runDir, "manifest.json"), "utf8"));
  for (const label of Object.keys(manifest.members)) assert.match(label, /^member-[A-Z]$/);
  assert.ok(!JSON.stringify(manifest.members).includes("mock/"), "delivered manifest entries must not leak model slugs");
  assert.ok(!readFileSync(join(runDir, "clusters.json"), "utf8").includes("mock/"), "clusters.json must not leak model slugs");
  const { readdirSync } = await import("node:fs");
  for (const f of readdirSync(join(runDir, "reviews"))) assert.match(f, /^member-[A-Z]\.json$/);

  // raw/ responses come verbatim from the provider and echo the model slug —
  // identity fields must be scrubbed before writing label-named files.
  for (const f of readdirSync(join(runDir, "raw"))) {
    assert.match(f, /^member-[A-Z]\.json$/);
    assert.ok(!readFileSync(join(runDir, "raw", f), "utf8").includes("mock/"), `raw/${f} must not leak the model slug`);
  }

  // Per-label cost correlates with the per-model estimate (pricing differs
  // by orders of magnitude across vendors) — manifest members must not carry
  // it; per-model actuals live model-keyed in costs.json (no labels → no leak).
  assert.ok(!JSON.stringify(manifest.members).includes("costUsd"), "per-label cost is a de-anonymization correlator");
  const costs = JSON.parse(readFileSync(join(runDir, "costs.json"), "utf8"));
  assert.deepEqual(Object.keys(costs).sort(), [...MOCK_MODELS].sort());
  assert.ok(Math.abs(Object.values(costs).reduce((a, b) => a + b, 0) - manifest.actualUsd) < 1e-9);

  // clusters.json must not preserve roster order (positional de-anonymization
  // against the roster list in request-meta.json): member lists are label-sorted.
  const clusters = JSON.parse(readFileSync(join(runDir, "clusters.json"), "utf8"));
  for (const c of clusters) {
    assert.deepEqual(c.models, [...c.models].sort(), "cluster.models must be label-sorted, not roster-ordered");
    const memberLabels = c.members.map((/** @type {any} */ m) => m.model);
    assert.deepEqual(memberLabels, [...memberLabels].sort(), "cluster.members must be label-sorted, not roster-ordered");
  }

  // Per-member stdout lines stay anonymous for delivered members.
  assert.match(r.stdout, /✓ member-[A-Z]:/);
  assert.ok(!/✓ mock\//.test(r.stdout), "delivered-member success lines must not name models");
  assert.ok(!/✓ member-[A-Z]:[^\n]*\$/.test(r.stdout), "per-member cost on stdout is the same correlator");
  r.cleanup();
});

test("--personas assigns lenses by label order, not roster order", async () => {
  /** @type {string[]} */
  const sentBodies = [];
  behavior = () => ({});
  completionHits = new Map();
  captureBody = (raw) => sentBodies.push(raw);
  try {
    const r = await runCli([...REVIEW_ARGS, "--personas"]);
    assert.equal(r.status, 0, r.output);
    const key = rosterKey(String(r.runDir));
    const sortedLabels = Object.keys(key).sort();
    // Reconstruct which persona each model received from the wire, and assert
    // it matches the model's LABEL rank — a roster-indexed persona would let
    // the synthesizer map lens → roster position → model (P1 x P3 leak).
    for (const raw of sentBodies) {
      const req = JSON.parse(raw);
      const label = Object.entries(key).find(([, m]) => m === req.model)?.[0];
      assert.ok(label, `roster-key maps ${req.model}`);
      const expectedRank = sortedLabels.indexOf(String(label));
      // Match the persona sentences exactly — the rubric itself mentions
      // "security"/"testing", so loose needles would collide with it.
      const system = req.messages[0].content;
      const personaRank = ["Prioritize correctness", "Prioritize security", "Prioritize API design", "Prioritize testing", "Prioritize operational"]
        .findIndex((needle) => system.includes(needle));
      assert.equal(personaRank, expectedRank, `${label} (${req.model}) got persona ${personaRank}, expected label rank ${expectedRank}`);
    }
    r.cleanup();
  } finally {
    captureBody = undefined;
  }
});

test("reasoning.effort is sent only to models that advertise support; provider.sort is sent to all", async () => {
  /** @type {Record<string, any>} */
  const sentByModel = {};
  behavior = () => ({});
  completionHits = new Map();
  captureBody = (raw) => {
    const req = JSON.parse(raw);
    sentByModel[req.model] = req;
  };
  try {
    const r = await runCli(REVIEW_ARGS);
    assert.equal(r.status, 0, r.output);
    // alpha/gamma advertise "reasoning" in supported_parameters.
    assert.deepEqual(sentByModel["mock/alpha"].reasoning, { effort: "medium" });
    assert.deepEqual(sentByModel["mock/gamma"].reasoning, { effort: "medium" });
    // beta/delta do not — sending it anyway would be a 400 on a real provider.
    assert.equal(sentByModel["mock/beta"].reasoning, undefined);
    assert.equal(sentByModel["mock/delta"].reasoning, undefined);
    // provider.sort is a routing hint, not a model capability — sent to everyone.
    for (const model of MOCK_MODELS) {
      assert.equal(sentByModel[model].provider.sort, "throughput", `${model} must carry provider.sort`);
    }
    // require_parameters is still scoped to the structured (response_format) path only.
    assert.equal(sentByModel["mock/alpha"].provider.require_parameters, true);
    assert.equal(sentByModel["mock/beta"].provider.require_parameters, undefined);
  } finally {
    captureBody = undefined;
  }
});

test("--reasoning-effort and --provider-sort flags override the bundled defaults", async () => {
  /** @type {Record<string, any>} */
  const sentByModel = {};
  behavior = () => ({});
  completionHits = new Map();
  captureBody = (raw) => {
    const req = JSON.parse(raw);
    sentByModel[req.model] = req;
  };
  try {
    const r = await runCli([...REVIEW_ARGS, "--reasoning-effort", "low", "--provider-sort", "price"]);
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(sentByModel["mock/alpha"].reasoning, { effort: "low" });
    assert.equal(sentByModel["mock/beta"].provider.sort, "price");
  } finally {
    captureBody = undefined;
  }
});

test("--reasoning-effort none disables reasoning even for models that support it", async () => {
  /** @type {Record<string, any>} */
  const sentByModel = {};
  behavior = () => ({});
  completionHits = new Map();
  captureBody = (raw) => {
    const req = JSON.parse(raw);
    sentByModel[req.model] = req;
  };
  try {
    const r = await runCli([...REVIEW_ARGS, "--reasoning-effort", "none"]);
    assert.equal(r.status, 0, r.output);
    assert.deepEqual(sentByModel["mock/alpha"].reasoning, { effort: "none" });
  } finally {
    captureBody = undefined;
  }
});

test("quorum larger than the roster is a preflight usage error — nothing is dispatched", async () => {
  behavior = () => ({});
  completionHits = new Map();
  // Single-member roster with the default quorum of 2: guaranteed exit 2
  // AFTER spending unless caught before dispatch.
  const r = await runCli(["review", "--input-file", DIFF, "--no-context", "--models", "mock/alpha"]);
  assert.equal(r.status, 1, r.output);
  assert.equal(completionHits.size, 0, "no money spent on a mathematically unwinnable run");
  assert.match(r.output, /[Qq]uorum/);
  r.cleanup();
});

test("a catalog entry without context_length does not zero the fit window", async () => {
  behavior = () => ({});
  completionHits = new Map();
  // mock/nolimit has context_length 0 in the catalog: the fit check must use
  // the known windows (alpha's 100k), not min(...,0)=0 which rejects any diff.
  const r = await runCli(["review", "--input-file", DIFF, "--no-context", "--models", "mock/alpha,mock/nolimit", "--quorum", "1"]);
  assert.equal(r.status, 0, r.output);
  assert.ok(!/context window \(0\)/.test(r.output), "must not abort against a zero window");
  r.cleanup();
});

test("--out refuses to overwrite an existing run directory", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const home = mkdtempSync(join(tmpdir(), "council-out-"));
  const out = join(home, "run");
  const first = await runCli([...REVIEW_ARGS, "--out", out]);
  assert.equal(first.status, 0, first.output);
  const second = await runCli([...REVIEW_ARGS, "--out", out]);
  assert.equal(second.status, 1, second.output);
  assert.match(second.output, /already contains/i);
  // The first run's spend record survives untouched.
  assert.ok(existsSync(join(out, "manifest.json")));
  first.cleanup();
  second.cleanup();
  rmSync(home, { recursive: true, force: true });
});

test("rejected API key (401 on every member) exits 4, not 2", async () => {
  behavior = () => ({ status: 401 });
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 4, r.output);
  assert.match(r.output, /rejected|API key/i);
  assert.ok(!/Quorum not met/.test(r.output), "auth failure must not be misdiagnosed as quorum/model flakiness");
  r.cleanup();
});

test("429 then success: exactly one retry, member recovers", async () => {
  behavior = (model, hits) => (model === "mock/alpha" && hits === 1 ? { status: 429 } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  assert.equal(completionHits.get("mock/alpha"), 2, "exactly one retry");
  assert.equal(completionHits.get("mock/beta"), 1);
  r.cleanup();
});

test("persistent 404 on one member: run continues 3/4, degraded, failure reported", async () => {
  behavior = (model) => (model === "mock/delta" ? { status: 404 } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  assert.equal(completionHits.get("mock/delta"), 1, "404 must not retry");
  const manifest = JSON.parse(readFileSync(join(String(r.runDir), "manifest.json"), "utf8"));
  // Failed members delivered no opinion — no bias risk; their identity is
  // kept in the manifest so the failure can be reported and the roster fixed.
  const failed = Object.values(manifest.members).find((m) => /** @type {any} */ (m).status === "failed");
  assert.equal(/** @type {any} */ (failed)?.model, "mock/delta");
  assert.equal(manifest.degraded, true);
  assert.match(r.output, /✗ mock\/delta/, "failure is reported, never silently dropped");
  r.cleanup();
});

test("happy path leaves no failures/ dir", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  assert.ok(!existsSync(join(String(r.runDir), "failures")), "no failed attempt, no failure record");
  r.cleanup();
});

test("empty completion then success: one retry, both attempts recorded, both billed", async () => {
  behavior = (model, hits) => (model === "mock/beta" && hits === 1 ? { content: "" } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  assert.equal(completionHits.get("mock/beta"), 2, "an empty completion gets exactly one retry");
  const runDir = String(r.runDir);
  const label = labelOf(runDir, "mock/beta");
  const manifest = JSON.parse(readFileSync(join(runDir, "manifest.json"), "utf8"));
  assert.equal(manifest.degraded, false);
  assert.equal(manifest.members[label].status, "ok");
  assert.ok(!JSON.stringify(manifest.members[label]).includes("mock/"), "a delivered member stays anonymous in the manifest");
  // The recovered empty is the evidence a flaky seat needs — keep it.
  const record = JSON.parse(readFileSync(join(runDir, manifest.members[label].diagnostics), "utf8"));
  assert.equal(record.attempts.length, 2);
  assert.equal(record.attempts[0].response.choices[0].message.content, "");
  // Both attempts were 200s at $0.01 each in the mock.
  const costs = JSON.parse(readFileSync(join(runDir, "costs.json"), "utf8"));
  assert.ok(Math.abs(costs["mock/beta"] - 0.02) < 1e-9, `costs.json: ${JSON.stringify(costs)}`);
  assert.ok(Math.abs(manifest.actualUsd - 0.05) < 1e-9, `actualUsd ${manifest.actualUsd}`);
  r.cleanup();
});

test("empty completion then output-limit hit: the failure record keeps both attempts", async () => {
  behavior = (model, hits) =>
    model === "mock/alpha" ? (hits === 1 ? { content: "" } : { content: '{"verdict": "appr', finishReason: "length" }) : {};
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  const runDir = String(r.runDir);
  const record = JSON.parse(readFileSync(join(runDir, "failures", `${labelOf(runDir, "mock/alpha")}.json`), "utf8"));
  assert.equal(record.finishReason, "length");
  assert.deepEqual(
    record.attempts.map((/** @type {any} */ a) => a.response.choices[0].finish_reason),
    ["stop", "length"],
  );
  r.cleanup();
});

test("malformed 200 body: status and body kept in the attempt record", async () => {
  behavior = (model) => (model === "mock/delta" ? { rawBody: "<html>502 Bad Gateway</html>" } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  assert.equal(completionHits.get("mock/delta"), 2, "a malformed body keeps its one retry");
  const runDir = String(r.runDir);
  const label = labelOf(runDir, "mock/delta");
  const manifest = JSON.parse(readFileSync(join(runDir, "manifest.json"), "utf8"));
  assert.match(manifest.members[label].error, /^Malformed response from mock\/delta \(HTTP 200, not JSON\)/);
  const record = JSON.parse(readFileSync(join(runDir, "failures", `${label}.json`), "utf8"));
  assert.deepEqual(record.attempts[0], { httpStatus: 200, body: "<html>502 Bad Gateway</html>" });
  r.cleanup();
});

test("empty-completion retry must fit under the hard cap: no headroom → no second request", async () => {
  // First run only to learn the exact payload; worst case is computed from it
  // with the mock catalog prices, the same math the gate uses.
  behavior = () => ({});
  completionHits = new Map();
  const probe = await runCli(REVIEW_ARGS);
  assert.equal(probe.status, 0, probe.output);
  const inputTokens = estimateTokens(readFileSync(join(String(probe.runDir), "input.txt"), "utf8"));
  probe.cleanup();
  const perMember = inputTokens * 0.000001 + 24000 * 0.000002;
  const worstCase = MOCK_MODELS.length * perMember;

  behavior = (model) => (model === "mock/beta" ? { content: "" } : {});
  completionHits = new Map();
  // Headroom of half a member's worst case: the gate passes, a retry cannot.
  const r = await runCli([...REVIEW_ARGS, "--budget", String(worstCase + perMember / 2), "--yes"]);
  assert.equal(r.status, 0, r.output);
  assert.equal(completionHits.get("mock/beta"), 1, "no retry without budget headroom");
  const manifest = JSON.parse(readFileSync(join(String(r.runDir), "manifest.json"), "utf8"));
  const failed = /** @type {any} */ (Object.values(manifest.members).find((m) => /** @type {any} */ (m).status === "failed"));
  assert.match(failed.error, /not retried: no budget headroom/);
  r.cleanup();
});

test("empty completion twice: member fails, both attempts persisted to failures/, cost counted", async () => {
  behavior = (model) =>
    model === "mock/beta"
      ? { content: "", finishReason: "length", cost: 0.003, usage: { completion_tokens: 3000, completion_tokens_details: { reasoning_tokens: 3000 } } }
      : {};
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  assert.equal(completionHits.get("mock/beta"), 2, "retried once, then gave up");
  const runDir = String(r.runDir);
  const manifest = JSON.parse(readFileSync(join(runDir, "manifest.json"), "utf8"));
  const [label, entry] = /** @type {[string, any]} */ (Object.entries(manifest.members).find(([, m]) => /** @type {any} */ (m).status === "failed"));
  assert.equal(entry.model, "mock/beta");
  assert.match(entry.error, /^Empty completion from mock\/beta \(finish_reason=length, completion_tokens=3000, reasoning_tokens=3000\)$/);
  assert.equal(entry.diagnostics, join("failures", `${label}.json`));

  const record = JSON.parse(readFileSync(join(runDir, entry.diagnostics), "utf8"));
  assert.equal(record.model, "mock/beta");
  assert.equal(record.attempts.length, 2);
  for (const a of record.attempts) {
    // Unscrubbed on purpose: provider and generation id are the diagnosis.
    assert.equal(a.response.provider, "MockCloud");
    assert.equal(a.response.id, "gen-mock");
    assert.equal(a.response.choices[0].finish_reason, "length");
  }
  // Billed empties are real spend — the run's actual cost must include them.
  const costs = JSON.parse(readFileSync(join(runDir, "costs.json"), "utf8"));
  assert.ok(Math.abs(costs["mock/beta"] - 0.006) < 1e-9, `costs.json: ${JSON.stringify(costs)}`);
  assert.ok(Math.abs(manifest.actualUsd - 0.036) < 1e-9, `actualUsd ${manifest.actualUsd}`);
  r.cleanup();
});

test("an echoed key cut by a truncation boundary is redacted before the cut", async () => {
  // 486 + 14: the 500-char error snippet would end inside the key, and the
  // 20,000-char body cap likewise. Redact-then-slice leaves no fragment.
  const KEY_TAIL = TEST_KEY.slice(6); // "test-SECRET-…" — the placeholder starts with "sk-or" too
  behavior = (model) =>
    model === "mock/delta"
      ? { status: 404, body: `${"x".repeat(486)}${TEST_KEY} ${"y".repeat(19_470)}${TEST_KEY}` }
      : model === "mock/beta"
        ? { rawBody: `${"x".repeat(186)}${TEST_KEY}` }
        : {};
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  const runDir = String(r.runDir);
  assert.ok(!r.output.includes(KEY_TAIL.slice(0, 6)), "no key fragment on stdout/stderr");
  assert.ok(!readFileSync(join(runDir, "manifest.json"), "utf8").includes(KEY_TAIL.slice(0, 6)), "no key fragment in the manifest");
  for (const model of ["mock/delta", "mock/beta"]) {
    const text = readFileSync(join(runDir, "failures", `${labelOf(runDir, model)}.json`), "utf8");
    assert.ok(!text.includes(KEY_TAIL.slice(0, 6)), `no key fragment in ${model}'s failure record`);
  }
  r.cleanup();
});

test("the inactive key variable is redacted before truncation too", async () => {
  const OTHER_KEY = "sk-or-other-INACTIVE-DO-NOT-PRINT";
  behavior = (model) =>
    model === "mock/delta" ? { status: 404, body: `${"x".repeat(486)}${OTHER_KEY} ${"y".repeat(19_467)}${OTHER_KEY}` } : {};
  completionHits = new Map();
  // AI_COUNCIL_OPENROUTER_API_KEY (TEST_KEY) is the one sent; OPENROUTER_API_KEY sits unused in the env.
  const r = await runCli(REVIEW_ARGS, { OPENROUTER_API_KEY: OTHER_KEY });
  assert.equal(r.status, 0, r.output);
  const runDir = String(r.runDir);
  const fragment = "other-I";
  assert.ok(!r.output.includes(fragment), "no inactive-key fragment on stdout/stderr");
  assert.ok(!readFileSync(join(runDir, "manifest.json"), "utf8").includes(fragment), "no inactive-key fragment in the manifest");
  const text = readFileSync(join(runDir, "failures", `${labelOf(runDir, "mock/delta")}.json`), "utf8");
  assert.ok(!text.includes(fragment), "no inactive-key fragment in the failure record");
  r.cleanup();
});

test("non-retryable HTTP error: status and body persisted to failures/, key redacted", async () => {
  behavior = (model) =>
    model === "mock/delta" ? { status: 404, body: JSON.stringify({ error: { message: `No endpoints for key ${TEST_KEY}` } }) } : {};
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  const runDir = String(r.runDir);
  const label = labelOf(runDir, "mock/delta");
  const text = readFileSync(join(runDir, "failures", `${label}.json`), "utf8");
  assert.ok(!text.includes(TEST_KEY), "failure records must never contain the API key");
  const record = JSON.parse(text);
  assert.equal(record.attempts.length, 1);
  assert.equal(record.attempts[0].httpStatus, 404);
  assert.match(record.attempts[0].body, /No endpoints/);
  r.cleanup();
});

test("timeout: failures/ records the aborted attempt", async () => {
  behavior = (model) => (model === "mock/gamma" ? { delayMs: 3000 } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS, { COUNCIL_TIMEOUT_MS: "400" });
  assert.equal(r.status, 0, r.output);
  const runDir = String(r.runDir);
  const record = JSON.parse(readFileSync(join(runDir, "failures", `${labelOf(runDir, "mock/gamma")}.json`), "utf8"));
  assert.match(record.error, /^Timeout after/);
  assert.deepEqual(record.attempts, [{ error: "timeout after 400 ms" }]);
  r.cleanup();
});

test("output-limit hit: member still delivers, full response goes to failures/, raw/ stays scrubbed", async () => {
  behavior = (model) => (model === "mock/alpha" ? { content: '{"verdict": "approve", "summ', finishReason: "length" } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  assert.equal(completionHits.get("mock/alpha"), 1, "a truncated answer is not retried");
  const runDir = String(r.runDir);
  const label = labelOf(runDir, "mock/alpha");
  const manifest = JSON.parse(readFileSync(join(runDir, "manifest.json"), "utf8"));
  assert.equal(manifest.members[label].status, "parse_failed");
  assert.match(manifest.members[label].parse, /truncated at max_tokens/);
  assert.equal(manifest.members[label].diagnostics, join("failures", `${label}.json`));
  assert.ok(!JSON.stringify(manifest.members[label]).includes("mock/"), "a delivered member stays anonymous in the manifest");
  const record = JSON.parse(readFileSync(join(runDir, "failures", `${label}.json`), "utf8"));
  assert.equal(record.finishReason, "length");
  assert.equal(record.attempts.length, 1);
  assert.equal(record.attempts[0].response.provider, "MockCloud");
  assert.ok(!readFileSync(join(runDir, "raw", `${label}.json`), "utf8").includes("mock/"), "raw/ is still identity-scrubbed");
  r.cleanup();
});

test("quorum failure: 3 of 4 members down → exit 2", async () => {
  behavior = (model) => (model === "mock/alpha" ? {} : { status: 404 });
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 2, r.output);
  assert.match(r.output, /Quorum not met/);
  assert.doesNotMatch(r.output, /ai-review skill|as a fallback/, "ai-review shares the backend, so it is no fallback");
  assert.match(r.output, /ask your human partner how to proceed/);
  r.cleanup();
});

test("timeout: slow member is aborted, others deliver, degraded exit 0", async () => {
  behavior = (model) => (model === "mock/gamma" ? { delayMs: 3000 } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS, { COUNCIL_TIMEOUT_MS: "400" });
  assert.equal(r.status, 0, r.output);
  const manifest = JSON.parse(readFileSync(join(String(r.runDir), "manifest.json"), "utf8"));
  const failed = /** @type {any} */ (Object.values(manifest.members).find((m) => /** @type {any} */ (m).status === "failed"));
  assert.equal(failed?.model, "mock/gamma");
  assert.match(String(failed?.error), /Timeout/);
  r.cleanup();
});

test("unparseable member response is kept as unstructured and counts toward quorum", async () => {
  behavior = (model) => (model === "mock/beta" ? { content: "I simply approve of this change." } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  const beta = labelOf(String(r.runDir), "mock/beta");
  const review = JSON.parse(readFileSync(join(String(r.runDir), "reviews", `${beta}.json`), "utf8"));
  assert.match(review.unstructured, /simply approve/);
  const manifest = JSON.parse(readFileSync(join(String(r.runDir), "manifest.json"), "utf8"));
  assert.equal(manifest.members[beta].status, "parse_failed");
  r.cleanup();
});

test("budget gate blocks BEFORE any completion request reaches the wire → exit 3", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli([...REVIEW_ARGS, "--confirm-threshold", "0"]);
  assert.equal(r.status, 3, r.output);
  assert.equal(completionHits.size, 0, "zero POST /chat/completions hits");
  assert.match(r.output, /human partner/);
  r.cleanup();
});

test("hard cap refuses even with --yes → exit 3, zero hits", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli([...REVIEW_ARGS, "--budget", "0", "--yes"]);
  assert.equal(r.status, 3, r.output);
  assert.equal(completionHits.size, 0);
  r.cleanup();
});

test("missing API key → exit 4, nothing dispatched, no key material in output", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS, { AI_COUNCIL_OPENROUTER_API_KEY: "", OPENROUTER_API_KEY: "" });
  assert.equal(r.status, 4, r.output);
  assert.equal(completionHits.size, 0);
  assert.match(r.output, /openrouter\.ai\/keys/);
  assert.match(r.output, /AI_COUNCIL_OPENROUTER_API_KEY/, "names the council's own variable first");
  r.cleanup();
});

test("AI_COUNCIL_OPENROUTER_API_KEY is the key actually sent, and wins over OPENROUTER_API_KEY", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const DECOY = "sk-or-decoy-GENERIC-KEY";
  /** @type {string[]} */
  const seen = [];
  captureAuth = (auth) => seen.push(auth);
  const r = await runCli(REVIEW_ARGS, { OPENROUTER_API_KEY: DECOY });
  captureAuth = undefined;
  assert.equal(r.status, 0, r.output);
  assert.ok(seen.length > 0, "members were dispatched");
  for (const auth of seen) {
    assert.equal(auth, `Bearer ${TEST_KEY}`, "the council's own key authorizes the request");
  }
  assert.ok(!r.output.includes(DECOY), "the unused key is redacted too");
  assert.match(r.stderr, /key from AI_COUNCIL_OPENROUTER_API_KEY/);
  r.cleanup();
});

test("falls back to OPENROUTER_API_KEY, and says that it did", async () => {
  behavior = () => ({});
  completionHits = new Map();
  /** @type {string[]} */
  const seen = [];
  captureAuth = (auth) => seen.push(auth);
  const r = await runCli(REVIEW_ARGS, { AI_COUNCIL_OPENROUTER_API_KEY: "", OPENROUTER_API_KEY: TEST_KEY });
  captureAuth = undefined;
  assert.equal(r.status, 0, r.output);
  assert.ok(seen.length > 0, "members were dispatched");
  assert.equal(seen[0], `Bearer ${TEST_KEY}`);
  assert.match(r.stderr, /OPENROUTER_API_KEY \(fallback\)/, "the borrowed key is announced, not silent");
  assert.ok(!r.output.includes(TEST_KEY), "announcing the source must not print the key");
  r.cleanup();
});

test("redaction: API key never appears in output even when the server echoes it", async () => {
  behavior = () => ({
    status: 401,
    body: JSON.stringify({ error: { message: `bad token: Bearer ${TEST_KEY}` } }),
  });
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.notEqual(r.status, 0);
  assert.ok(!r.output.includes(TEST_KEY), "literal key must never be printed");
  assert.match(r.output, /sk-or-\*\*\*/, "redaction placeholder appears instead");
  r.cleanup();
});

test("dry-run makes no completion requests and prints the estimate table", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli([...REVIEW_ARGS, "--dry-run"], { AI_COUNCIL_OPENROUTER_API_KEY: "", OPENROUTER_API_KEY: "" });
  assert.equal(r.status, 0, r.output);
  assert.equal(completionHits.size, 0);
  assert.match(r.stdout, /Estimated total/);
  r.cleanup();
});

test("dry-run assumes the measured output length per member, with its source", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli([...REVIEW_ARGS, "--dry-run"], { AI_COUNCIL_OPENROUTER_API_KEY: "", OPENROUTER_API_KEY: "" });
  assert.equal(r.status, 0, r.output);
  // alpha/gamma advertise reasoning support in the mock catalog, beta/delta do not.
  assert.match(r.stdout, /'mock\/alpha'.*9000.*'reasoning default'/, "reasoning member assumes the reasoning default");
  assert.match(r.stdout, /'mock\/gamma'.*9000.*'reasoning default'/);
  assert.match(r.stdout, /'mock\/beta'.*3000.*'non-reasoning default'/, "non-reasoning member assumes the flat default");
  assert.match(r.stdout, /'mock\/delta'.*3000.*'non-reasoning default'/);
  r.cleanup();
});

test("a repo .ai-council.json calibrates one member's estimate without touching the others", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const repo = mkdtempSync(join(tmpdir(), "council-repo-config-"));
  try {
    // The config is found at the git toplevel or, as here (no git repo), the cwd.
    writeFileSync(
      join(repo, ".ai-council.json"),
      JSON.stringify({ expectedOutputTokens: { models: { "mock/alpha": 4321 } } }),
    );
    const r = await runCli(["review", "--input-file", DIFF, "--no-context", "--models", MOCK_MODELS.join(","), "--dry-run"], {}, repo);
    assert.equal(r.status, 0, r.output);
    assert.match(r.stdout, /'mock\/alpha'.*4321.*'model entry'/, "the repo entry wins over the class defaults");
    assert.match(r.stdout, /'mock\/beta'.*3000.*'non-reasoning default'/, "unlisted members keep their class default");
    r.cleanup();
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("the user config and the repo config merge their expectedOutputTokens", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const cfgHome = mkdtempSync(join(tmpdir(), "council-cfg-"));
  const repo = mkdtempSync(join(tmpdir(), "council-repo-merge-"));
  try {
    // The user config sets the reasoning default and one per-model entry; the
    // repo config adds a second per-model entry. The models map merges across
    // the layers; each model's own entry wins over the class default.
    mkdirSync(join(cfgHome, "ai-council-review"), { recursive: true });
    writeFileSync(
      join(cfgHome, "ai-council-review", "config.json"),
      JSON.stringify({ expectedOutputTokens: { reasoningDefault: 7777, models: { "mock/beta": 1234 } } }),
    );
    // The config is found at the git toplevel or, as here (no git repo), the cwd.
    writeFileSync(join(repo, ".ai-council.json"), JSON.stringify({ expectedOutputTokens: { models: { "mock/alpha": 4321 } } }));
    const r = await runCli(["review", "--input-file", DIFF, "--no-context", "--models", MOCK_MODELS.join(","), "--dry-run"], { XDG_CONFIG_HOME: cfgHome }, repo);
    assert.equal(r.status, 0, r.output);
    assert.match(r.stdout, /'mock\/alpha'.*4321.*'model entry'/, "repo model entry wins over everything");
    assert.match(r.stdout, /'mock\/beta'.*1234.*'model entry'/, "user model entry wins over the class defaults");
    assert.match(r.stdout, /'mock\/gamma'.*7777.*'reasoning default'/, "user reasoningDefault applies to unlisted reasoning members");
    assert.match(r.stdout, /'mock\/delta'.*3000.*'non-reasoning default'/, "non-reasoning default stays bundled");
    r.cleanup();
  } finally {
    rmSync(cfgHome, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});

test("pricing comes from the live catalog on every run, never from a cache", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const stateHome = mkdtempSync(join(tmpdir(), "council-state-"));
  try {
    for (let i = 0; i < 2; i++) {
      const r = await runCli([...REVIEW_ARGS, "--dry-run"], { XDG_STATE_HOME: stateHome });
      assert.equal(r.status, 0, r.output);
      assert.equal(modelsHits, 1, `run ${i + 1} must fetch the catalog itself`);
      r.cleanup();
    }
    assert.ok(
      !readdirSync(stateHome, { recursive: true, encoding: "utf8" }).some((p) => p.split("/").pop() === "models-cache.json"),
      "no models-cache.json anywhere under the state home",
    );
  } finally {
    rmSync(stateHome, { recursive: true, force: true });
  }
});

test("--no-cache is accepted, exits 0 on --dry-run, and announces that it has no effect", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli([...REVIEW_ARGS, "--dry-run", "--no-cache"], { AI_COUNCIL_OPENROUTER_API_KEY: "", OPENROUTER_API_KEY: "" });
  assert.equal(r.status, 0, r.output);
  assert.equal(r.stderr.match(/--no-cache is no longer needed: the catalog is fetched on every run\./g)?.length, 1, "exactly one notice line on stderr");
  r.cleanup();
});

test("outcomes show --no-cache exits 0 and prints no --no-cache notice", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli(["outcomes", "show", "--no-cache"]);
  assert.equal(r.status, 0, r.output);
  assert.ok(!r.stderr.includes("--no-cache is no longer needed"), "the outcomes branch must not print the notice");
  r.cleanup();
});

test("every model of the default preset has its own measured entry", () => {
  const presets = JSON.parse(readFileSync(join(HERE, "..", "references", "presets.json"), "utf8"));
  for (const slug of presets.presets.default) {
    assert.ok(presets.expectedOutputTokens.models[slug] > 0, `${slug} must have an expectedOutputTokens.models entry`);
  }
});

test("unknown rubric fails as a usage error before any dispatch", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli([...REVIEW_ARGS, "--rubric", "bogus"]);
  assert.equal(r.status, 1, r.output);
  assert.equal(completionHits.size, 0, "no member requests for a config error");
  assert.match(r.output, /Unknown rubric/);
  r.cleanup();
});

test("trimmed payload is what actually reaches the wire (estimate ≡ sent)", async () => {
  /** @type {string[]} */
  const sentBodies = [];
  behavior = () => ({});
  completionHits = new Map();
  captureBody = (raw) => sentBodies.push(raw);
  try {
    // Oversized generated file must be dropped from the DISPATCHED prompt,
    // not only from input.txt/cost estimate (round-2 review finding).
    const home = mkdtempSync(join(tmpdir(), "council-fit-"));
    const bigDiff = join(home, "big.patch");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(
      bigDiff,
      `diff --git a/src/app.js b/src/app.js\n+real change\n` +
        `diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml\n${"+lock noise\n".repeat(60000)}`,
    );
    const r = await runCli(["review", "--input-file", bigDiff, "--no-context", "--models", MOCK_MODELS.join(",")]);
    assert.equal(r.status, 0, r.output);
    assert.ok(sentBodies.length >= 4, "members received requests");
    for (const raw of sentBodies) {
      const user = JSON.parse(raw).messages.at(-1).content;
      assert.ok(!user.includes("lock noise"), "dropped file must not be dispatched");
      assert.match(user, /real change/);
      assert.match(user, /TRUNCATED FILES/, "blind-spot notice is dispatched too");
    }
    r.cleanup();
    rmSync(home, { recursive: true, force: true });
  } finally {
    captureBody = undefined;
  }
});

test("--verify cannot bypass roster validation during review", async () => {
  behavior = () => ({});
  completionHits = new Map();
  // The actual roster is invalid; a valid --verify list must NOT rescue it.
  const r = await runCli(["review", "--input-file", DIFF, "--no-context", "--models", "bogus/nope", "--verify", "mock/alpha"]);
  assert.equal(r.status, 1, r.output);
  assert.equal(completionHits.size, 0);
  assert.match(r.output, /Unknown model slug: bogus\/nope/);
  r.cleanup();
});

test("bare --branch (no base) parses and defaults instead of crashing", async () => {
  behavior = () => ({});
  completionHits = new Map();
  // Set up a git repo where main...HEAD is empty: parseArgs must accept the
  // valueless --branch and reach the "nothing to review" usage error.
  const { execFileSync } = await import("node:child_process");
  const repo = mkdtempSync(join(tmpdir(), "council-branch-"));
  const git = (/** @type {string[]} */ ...args) =>
    execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init");
  git("checkout", "-q", "-b", "feature");
  const r = await runCli(["review", "--branch", "--dry-run", "--models", MOCK_MODELS.join(",")], {}, repo);
  assert.equal(r.status, 1, r.output);
  assert.match(r.output, /Nothing to review/, "reached input validation, not a parseArgs crash");
  r.cleanup();
  rmSync(repo, { recursive: true, force: true });
});

test("unpriced (zero-cost catalog) member requires --yes — $0 estimate cannot bypass consent", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const blocked = await runCli(["review", "--input-file", DIFF, "--no-context", "--models", "mock/alpha,mock/free"]);
  assert.equal(blocked.status, 3, blocked.output);
  assert.equal(completionHits.size, 0, "nothing dispatched while unconfirmed");
  assert.match(blocked.output, /No catalog pricing for: mock\/free/);
  blocked.cleanup();

  const allowed = await runCli(["review", "--input-file", DIFF, "--no-context", "--models", "mock/alpha,mock/free", "--yes"]);
  assert.equal(allowed.status, 0, allowed.output);
  allowed.cleanup();
});

test("duplicate model slugs in the roster are rejected as a usage error", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const r = await runCli(["review", "--input-file", DIFF, "--no-context", "--models", "mock/alpha,mock/beta,mock/alpha"]);
  assert.equal(r.status, 1, r.output);
  assert.equal(completionHits.size, 0);
  assert.match(r.output, /Duplicate model slug/);
  r.cleanup();
});

// ---- ZDR mode (default on): preflight gate, provider.zdr, strict-endpoint pricing, served-provider record ----

/**
 * Run `fn` with the mock ZDR list replaced, and put the defaults back after.
 * @param {() => {model_id: string}[]} endpoints
 * @param {() => Promise<void>} fn
 * @param {number} [status]
 */
async function withZdr(endpoints, fn, status = 200) {
  zdrEndpoints = /** @type {any} */ (endpoints);
  zdrStatus = status;
  try {
    await fn();
  } finally {
    zdrEndpoints = defaultZdr;
    zdrStatus = 200;
  }
}

test("zdr: every request carries provider.zdr:true and a max_price equal to the dearest strict endpoint", async () => {
  /** @type {any[]} */
  const sent = [];
  behavior = () => ({});
  completionHits = new Map();
  captureBody = (raw) => sent.push(JSON.parse(raw));
  try {
    await withZdr(
      () => [
        ...defaultZdr(),
        zdrEp("mock/alpha", "PricyCloud", { pricing: { prompt: "0.000003", completion: "0.000006" } }),
        // a Safety Retention endpoint of mock/beta: on an account that allows it, provider.zdr alone would still admit it
        zdrEp("mock/beta", "RetainCloud", { safety_retention: true }),
      ],
      async () => {
        const r = await runCli(REVIEW_ARGS);
        assert.equal(r.status, 0, r.output);
        assert.equal(sent.length, 4);
        for (const body of sent) {
          assert.equal(body.provider.zdr, true, `${body.model} must carry provider.zdr`);
          const want = body.model === "mock/alpha" ? { prompt: 3, completion: 6 } : { prompt: 1, completion: 2 };
          assert.deepEqual(body.provider.max_price, want, `${body.model} max_price`);
          assert.equal(body.provider.sort, "throughput", "the existing routing hint is kept");
          // provider.only is the allowlist: only the strict endpoints' tags, never a Safety Retention endpoint's
          const wantOnly = body.model === "mock/alpha" ? ["mockcloud", "pricycloud"] : ["mockcloud"];
          assert.deepEqual(body.provider.only, wantOnly, `${body.model} provider.only`);
        }
        const meta = JSON.parse(readFileSync(join(String(r.runDir), "request-meta.json"), "utf8"));
        assert.equal(meta.config.zdr, true, "the resolved ZDR mode is part of the run record");
        r.cleanup();
      },
    );
  } finally {
    captureBody = undefined;
  }
});

test("zdr: a seat with no strict endpoint exits 1 before any completion request, naming the seat and the reason", async () => {
  behavior = () => ({});
  completionHits = new Map();
  await withZdr(
    () => defaultZdr().filter((e) => e.model_id !== "mock/delta").map((e) => (e.model_id === "mock/gamma" ? { ...e, safety_retention: true } : e)),
    async () => {
      const r = await runCli(REVIEW_ARGS);
      assert.equal(r.status, 1, r.output);
      assert.equal(completionHits.size, 0, "not one completion request may be sent");
      assert.match(r.output, /mock\/gamma[^\n]*Safety Retention/, "the Safety-Retention-only seat is named with its reason");
      assert.match(r.output, /mock\/delta[^\n]*not on the ZDR endpoint list/, "the unlisted seat is named with its reason");
      assert.match(r.output, /retention-ok/, "the message points at the non-ZDR preset");
      assert.match(r.output, /--no-zdr/, "and at the explicit way out");
      assert.ok(!r.output.includes(TEST_KEY));
      r.cleanup();
    },
  );
});

test("zdr: the preflight also stops --dry-run, which needs no key", async () => {
  behavior = () => ({});
  completionHits = new Map();
  await withZdr(
    () => defaultZdr().filter((e) => e.model_id !== "mock/alpha"),
    async () => {
      const r = await runCli([...REVIEW_ARGS, "--dry-run"], { AI_COUNCIL_OPENROUTER_API_KEY: "", OPENROUTER_API_KEY: "" });
      assert.equal(r.status, 1, r.output);
      assert.match(r.output, /mock\/alpha/);
      r.cleanup();
    },
  );
});

test("zdr: --no-zdr sends no zdr field, skips the ZDR list, and lets a seat without a strict endpoint run", async () => {
  /** @type {any[]} */
  const sent = [];
  behavior = () => ({});
  completionHits = new Map();
  captureBody = (raw) => sent.push(JSON.parse(raw));
  try {
    await withZdr(
      () => defaultZdr().map((e) => (e.model_id === "mock/gamma" ? { ...e, safety_retention: true } : e)),
      async () => {
        const r = await runCli([...REVIEW_ARGS, "--no-zdr"]);
        assert.equal(r.status, 0, r.output);
        assert.equal(zdrHits, 0, "the ZDR list is not fetched when ZDR mode is off");
        assert.equal(sent.length, 4);
        for (const body of sent) {
          assert.ok(!("zdr" in body.provider) && !("max_price" in body.provider) && !("only" in body.provider), "no ZDR field on the wire");
        }
        // leaving ZDR mode is never silent: the notice names where the setting came from
        assert.match(r.stderr, /ZDR mode is OFF \(--no-zdr\)/);
        assert.ok(!existsSync(join(String(r.runDir), "providers.json")) || !readFileSync(join(String(r.runDir), "providers.json"), "utf8").includes('"zdrStrict": true'), "nothing is claimed about ZDR");
        r.cleanup();
      },
    );
  } finally {
    captureBody = undefined;
  }
});

test("zdr: a preset whose policy turns ZDR off (user config) runs without the list", async () => {
  behavior = () => ({});
  completionHits = new Map();
  const cfgHome = mkdtempSync(join(tmpdir(), "council-policy-"));
  mkdirSync(join(cfgHome, "ai-council-review"), { recursive: true });
  writeFileSync(
    join(cfgHome, "ai-council-review", "config.json"),
    JSON.stringify({ presets: { "mock-open": MOCK_MODELS }, presetPolicy: { "mock-open": { zdr: false } } }),
  );
  await withZdr(
    () => defaultZdr().map((e) => (e.model_id === "mock/gamma" ? { ...e, safety_retention: true } : e)),
    async () => {
      const r = await runCli(["review", "--input-file", DIFF, "--no-context", "--preset", "mock-open"], { XDG_CONFIG_HOME: cfgHome });
      assert.equal(r.status, 0, r.output);
      assert.equal(zdrHits, 0);
      r.cleanup();
    },
  );
  rmSync(cfgHome, { recursive: true, force: true });
});

test("zdr: when the ZDR list cannot be read the run fails closed, before any request", async () => {
  behavior = () => ({});
  completionHits = new Map();
  await withZdr(defaultZdr, async () => {
    const r = await runCli(REVIEW_ARGS);
    assert.equal(r.status, 1, r.output);
    assert.equal(completionHits.size, 0);
    assert.match(r.output, /ZDR endpoint list/);
    assert.match(r.output, /--no-zdr/);
    r.cleanup();
  }, 503);
});

test("zdr: the hard cap prices the dearest strict endpoint, not the catalog's cheapest", async () => {
  behavior = () => ({});
  completionHits = new Map();
  // the catalog prices mock/alpha at 0.000002 per output token; one strict endpoint charges 0.0002 (100x)
  await withZdr(
    () => [...defaultZdr(), zdrEp("mock/alpha", "PricyCloud", { pricing: { prompt: "0.0001", completion: "0.0002" } })],
    async () => {
      const blocked = await runCli([...REVIEW_ARGS, "--budget", "0.5"]);
      assert.equal(blocked.status, 3, blocked.output);
      assert.equal(completionHits.size, 0, "nothing is sent when the worst case on a strict endpoint exceeds the cap");
      assert.match(blocked.output, /hard budget cap/);
      blocked.cleanup();
      // the same roster and cap pass when ZDR mode is off, because the catalog price is low
      const open = await runCli([...REVIEW_ARGS, "--budget", "0.5", "--no-zdr"]);
      assert.equal(open.status, 0, open.output);
      open.cleanup();
    },
  );
});

test("zdr: a seat whose smallest strict endpoint is too small for the payload gets a warning, not a refusal", async () => {
  behavior = () => ({});
  completionHits = new Map();
  await withZdr(
    () => [...defaultZdr(), zdrEp("mock/beta", "TinyCloud", { context_length: 50 })],
    async () => {
      const r = await runCli(REVIEW_ARGS);
      assert.equal(r.status, 0, r.output);
      assert.match(r.stderr, /mock\/beta[^\n]*smallest ZDR endpoint \(TinyCloud\)/);
      r.cleanup();
    },
  );
});

test("zdr: providers.json records the serving provider of every member, model-keyed, and carries no label", async () => {
  behavior = (model) => (model === "mock/delta" ? { status: 404, body: JSON.stringify({ error: { message: "No endpoints" } }) } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  const runDir = String(r.runDir);
  const text = readFileSync(join(runDir, "providers.json"), "utf8");
  const providers = JSON.parse(text);
  assert.deepEqual(Object.keys(providers).sort(), [...MOCK_MODELS].sort(), "one entry per model, delivered or failed");
  assert.deepEqual(providers["mock/alpha"].providers, ["MockCloud"]);
  assert.equal(providers["mock/alpha"].zdrStrict, true);
  assert.deepEqual(providers["mock/alpha"].generationIds, ["gen-mock"]);
  assert.equal(providers["mock/alpha"].finishReason, "stop");
  assert.deepEqual(providers["mock/delta"].providers, [], "a request that got no response has no provider");
  assert.equal(providers["mock/delta"].zdrStrict, null);
  assert.ok(!/member-[A-Z0-9]/.test(text), "a label next to a provider would de-anonymize the member");
  r.cleanup();
});

test("zdr: a member served by a provider that is not a strict endpoint of its model is flagged, the run still completes", async () => {
  behavior = (model) => (model === "mock/alpha" ? { provider: "EvilCloud" } : {});
  completionHits = new Map();
  const r = await runCli(REVIEW_ARGS);
  assert.equal(r.status, 0, r.output);
  assert.match(r.stderr, /mock\/alpha[^\n]*EvilCloud[^\n]*not a strict-ZDR endpoint/);
  const providers = JSON.parse(readFileSync(join(String(r.runDir), "providers.json"), "utf8"));
  assert.equal(providers["mock/alpha"].zdrStrict, false);
  assert.equal(providers["mock/beta"].zdrStrict, true);
  r.cleanup();
});

test("zdr: a seat whose only strict tag is the base of a Safety Retention tag is refused before any request", async () => {
  behavior = () => ({});
  completionHits = new Map();
  await withZdr(
    () => [
      ...defaultZdr().filter((e) => e.model_id !== "mock/alpha"),
      zdrEp("mock/alpha", "MockCloud", { tag: "mockcloud" }),
      zdrEp("mock/alpha", "MockCloud", { tag: "mockcloud/retain", safety_retention: true }),
    ],
    async () => {
      const r = await runCli(REVIEW_ARGS);
      assert.equal(r.status, 1, r.output);
      assert.equal(completionHits.size, 0);
      assert.match(r.output, /mock\/alpha[^\n]*cannot be told apart/);
      r.cleanup();
    },
  );
});

test("zdr: a provider that has a strict and a Safety Retention endpoint for the model is allowed by tag, and flagged as unconfirmed", async () => {
  /** @type {any[]} */
  const sent = [];
  behavior = () => ({});
  completionHits = new Map();
  captureBody = (raw) => sent.push(JSON.parse(raw));
  try {
    await withZdr(
      () => [
        ...defaultZdr().filter((e) => e.model_id !== "mock/alpha"),
        zdrEp("mock/alpha", "MockCloud", { tag: "mockcloud-eu" }),
        zdrEp("mock/alpha", "MockCloud", { tag: "mockcloud-us", safety_retention: true }),
      ],
      async () => {
        const r = await runCli(REVIEW_ARGS);
        assert.equal(r.status, 0, r.output);
        assert.deepEqual(sent.find((b) => b.model === "mock/alpha")?.provider.only, ["mockcloud-eu"], "only the strict tag is allowed");
        assert.match(r.stderr, /could not confirm which endpoint served mock\/alpha/);
        const providers = JSON.parse(readFileSync(join(String(r.runDir), "providers.json"), "utf8"));
        assert.equal(providers["mock/alpha"].zdrStrict, null);
        r.cleanup();
      },
    );
  } finally {
    captureBody = undefined;
  }
});

test("zdr: `models` shows how many strict ZDR endpoints each seat has and still exits 0 for a seat without one", async () => {
  behavior = () => ({});
  await withZdr(
    () => defaultZdr().map((e) => (e.model_id === "mock/gamma" ? { ...e, safety_retention: true } : e)),
    async () => {
      const r = await runCli(["models", "--models", "mock/alpha,mock/gamma"]);
      assert.equal(r.status, 0, r.output);
      assert.match(r.stdout, /strict ZDR/);
      const rows = r.stdout.split("\n");
      assert.match(rows.find((/** @type {string} */ l) => l.includes("mock/alpha")) ?? "", /'1'/);
      assert.match(rows.find((/** @type {string} */ l) => l.includes("mock/gamma")) ?? "", /'0'/);
      r.cleanup();
    },
  );
});
