#!/usr/bin/env node
// @ts-check
/**
 * ai-council-review — dispatch a review to a council of frontier models via
 * the OpenRouter API.
 *
 * Usage:
 *   council.mjs review [--pr N | --staged | --branch [base] | --input-file F | file...]
 *                      [--rubric code|plan|doc] [--preset NAME | --models a,b,c]
 *                      [--dry-run] [--yes] [--budget USD] [--timeout SECS]
 *                      [--out DIR] [--context "..."] [--plan PATH]
 *                      [--no-context] [--personas] [--zdr | --no-zdr]
 *   council.mjs models [--preset NAME | --models a,b,c] [--verify slug,...]
 *   council.mjs outcomes record --run RUN_DIR --json '{"member-A": {"verified": 2, "refuted": 1, "uncertain": 0}, ...}'
 *   council.mjs outcomes show
 *
 * `--no-cache` is still accepted but has no effect: the model catalog is
 * fetched fresh on every run.
 *
 * Exit codes:
 *   0  success (quorum met; possibly degraded — see manifest.json)
 *   1  usage/input error (bad args, nothing to review, unknown slug/preset)
 *   2  quorum failed (fewer than `quorum` members returned a review)
 *   3  budget gate blocked the dispatch (nothing was sent)
 *   4  API key missing or rejected
 *
 * Env: AI_COUNCIL_OPENROUTER_API_KEY (the council's own key; required to
 *      dispatch, never logged) or OPENROUTER_API_KEY as a fallback,
 *      OPENROUTER_BASE_URL, COUNCIL_TIMEOUT_MS, AI_COUNCIL_MODELS,
 *      AI_COUNCIL_PRESET, AI_COUNCIL_BUDGET_USD, AI_COUNCIL_QUORUM,
 *      AI_COUNCIL_REASONING_EFFORT, AI_COUNCIL_PROVIDER_SORT, AI_COUNCIL_ZDR,
 *      XDG_STATE_HOME, REVIEW_BASE_BRANCH.
 *
 * ZDR mode is on by default: every seat must have a strict-ZDR endpoint on
 * OpenRouter's public list (checked before any request), requests carry
 * provider.zdr and a max_price, and cost is priced from those endpoints.
 * `--no-zdr` (or the `retention-ok` preset) turns it off.
 *
 * The API key is read from the environment ONLY — never a flag (argv leaks
 * via `ps` and shell history). All error output passes through redact().
 */

import { parseArgs } from "node:util";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, basename } from "node:path";
import process from "node:process";

import { resolveConfig, gitToplevel } from "./lib/config.mjs";
import { getModelsCatalog, getZdrEndpoints, validateSlugs, chatCompletion, redact, CompletionError } from "./lib/openrouter.mjs";
import { strictEndpoints, allowedTags, zdrPreflight, applyZdrPrices, maxPriceFor, contextWarnings, servedRecord } from "./lib/zdr.mjs";
import { estimateCost, budgetGate, estimateTokens, createRetryAllowance, worstCaseRequestUsd, assumedOutputTokens } from "./lib/budget.mjs";
import { gatherInput, fitPayload, UsageError } from "./lib/input.mjs";
import { buildMessages, loadRubric, assembleUserPayload } from "./lib/prompts.mjs";
import { RESPONSE_FORMAT, extractJson, validateReview } from "./lib/schema.mjs";
import { clusterFindings } from "./lib/cluster.mjs";
import { recordOutcomes, aggregateOutcomes } from "./lib/outcomes.mjs";

const EXIT = { OK: 0, USAGE: 1, QUORUM: 2, BUDGET: 3, AUTH: 4 };

const major = Number(process.versions.node.split(".")[0]);
if (major < 20) {
  console.error(`ai-council-review requires node >= 20 (found ${process.versions.node})`);
  process.exit(EXIT.USAGE);
}

/**
 * Where the OpenRouter key comes from, in precedence order.
 *
 * The council has its own variable so it can be pointed at a dedicated,
 * budget-capped key instead of silently inheriting whatever generic
 * OPENROUTER_API_KEY a shell happens to export. A council run fans the same
 * payload out to several third-party providers and spends real money doing
 * it — not a choice to make by accident. The generic name still works, but
 * a run that falls back to it says so.
 */
const API_KEY_VARS = ["AI_COUNCIL_OPENROUTER_API_KEY", "OPENROUTER_API_KEY"];

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {{key: string|undefined, source: string|undefined}}
 */
function resolveApiKey(env) {
  const source = API_KEY_VARS.find((name) => env[name]);
  return { key: source ? env[source] : undefined, source };
}

/**
 * Redact every key the council *could* have read, not just the active one:
 * with two candidate variables, the unused value is still key material
 * present in this process's environment.
 *
 * @param {string} text
 * @param {NodeJS.ProcessEnv} env
 */
function redactKeys(text, env) {
  return API_KEY_VARS.reduce((acc, name) => redact(acc, env[name]), text);
}

/** Experimental --personas focus areas, applied in roster order. */
const PERSONAS = [
  "Prioritize correctness and failure modes above all else.",
  "Prioritize security: trust boundaries, injection, secrets, authz.",
  "Prioritize API design, maintainability, and long-term cost of this change.",
  "Prioritize testing: what is untested, untestable, or asserting the wrong thing.",
  "Prioritize operational concerns: performance, resource use, observability.",
];

function stateRoot(/** @type {NodeJS.ProcessEnv} */ env) {
  return join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "ai-council-review");
}

/** @param {string} cwd @param {NodeJS.ProcessEnv} env */
function makeRunDir(cwd, env, /** @type {string|undefined} */ override) {
  const slug = basename(gitToplevel(cwd) ?? cwd).replace(/[^a-zA-Z0-9._-]/g, "_");
  const runId = new Date().toISOString().replace(/[:.]/g, "-").replace("T", "-").slice(0, 19);
  let dir = override ?? join(stateRoot(env), slug, runId);
  if (override) {
    // Same guarantee for explicit --out: never overwrite a run's spend
    // record or roster key (request-meta.json is written pre-dispatch, so
    // its presence means money may have been spent from this directory).
    if (existsSync(join(dir, "request-meta.json")) || existsSync(join(dir, "manifest.json"))) {
      throw new UsageError(`--out ${dir} already contains a council run. Refusing to overwrite its record — pick a fresh directory.`);
    }
  } else {
    // Never reuse a run dir — a same-second collision would overwrite the
    // spend record of the earlier run.
    for (let n = 2; existsSync(dir); n++) dir = join(stateRoot(env), slug, `${runId}-${n}`);
  }
  mkdirSync(join(dir, "raw"), { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, "reviews"), { recursive: true, mode: 0o700 });
  return dir;
}

/**
 * Anonymous member labels, shuffled so neither label order nor file order
 * reveals roster position (the pre-dispatch estimate table legitimately
 * lists models in roster order). The synthesizer is an LLM with documented
 * brand/self-preference biases — synthesis inputs carry labels only; the
 * label→model mapping lives in roster-key.json, to be read only after
 * ranking (synthesis protocol step 7).
 *
 * @param {number} n
 * @returns {string[]} labels[i] is the label for roster index i
 */
function anonymousLabels(n) {
  const labels = Array.from({ length: n }, (_, i) =>
    i < 26 ? `member-${String.fromCharCode(65 + i)}` : `member-${i + 1}`,
  );
  for (let i = labels.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [labels[i], labels[j]] = [labels[j], labels[i]];
  }
  return labels;
}

const USD = (/** @type {number} */ n) => `$${n.toFixed(n < 0.1 ? 4 : 2)}`;

async function main() {
  // parseArgs cannot express an optional-value flag; `--branch [base]` is
  // documented with the base optional. Normalize a bare `--branch` (next
  // token missing or another flag) to `--branch=` so defaulting kicks in.
  const argv = process.argv.slice(2).flatMap((token, i, all) => {
    if (token !== "--branch") return [token];
    const next = all[i + 1];
    return next === undefined || next.startsWith("-") ? ["--branch="] : [token];
  });

  const { values: flags, positionals: rawPositionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      pr: { type: "string" },
      staged: { type: "boolean" },
      branch: { type: "string" },
      "input-file": { type: "string" },
      rubric: { type: "string" },
      preset: { type: "string" },
      models: { type: "string" },
      "dry-run": { type: "boolean" },
      yes: { type: "boolean" },
      budget: { type: "string" },
      timeout: { type: "string" },
      out: { type: "string" },
      context: { type: "string" },
      plan: { type: "string" },
      "no-context": { type: "boolean" },
      "no-cache": { type: "boolean" },
      personas: { type: "boolean" },
      verify: { type: "string" },
      run: { type: "string" },
      json: { type: "string" },
      quorum: { type: "string" },
      "confirm-threshold": { type: "string" },
      "max-output-tokens": { type: "string" },
      "reasoning-effort": { type: "string" },
      "provider-sort": { type: "string" },
      zdr: { type: "boolean" },
      "no-zdr": { type: "boolean" },
    },
  });

  const [command, ...positionals] = rawPositionals;
  if (command !== "review" && command !== "models" && command !== "outcomes") {
    throw new UsageError(`Unknown command "${command ?? ""}". Use: council.mjs review|models|outcomes (see file header for flags).`);
  }

  const env = process.env;
  const cwd = process.cwd();

  // ---- outcomes (offline: no config resolution, no catalog, no network) ----
  if (command === "outcomes") {
    const sub = positionals[0];
    if (sub === "record") {
      if (!flags.run || !flags.json) {
        throw new UsageError('outcomes record needs --run RUN_DIR and --json \'{"member-A": {"verified": 2, "refuted": 1, "uncertain": 0}}\'');
      }
      /** @type {Record<string, import("./lib/outcomes.mjs").Tally>} */
      let verdictsByLabel;
      try {
        verdictsByLabel = JSON.parse(String(flags.json));
      } catch (e) {
        throw new UsageError(`--json is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
      }
      const record = recordOutcomes({ runDir: String(flags.run), stateDir: stateRoot(env), verdictsByLabel });
      console.log(`Recorded outcomes for ${Object.keys(record.models).length} member(s) → ${join(stateRoot(env), "outcomes.jsonl")}`);
      process.exit(EXIT.OK);
    }
    if (sub === "show") {
      const rows = aggregateOutcomes(stateRoot(env));
      if (rows.length === 0) {
        console.log(`No outcomes recorded yet (${join(stateRoot(env), "outcomes.jsonl")}).`);
        process.exit(EXIT.OK);
      }
      console.table(rows.map((r) => ({ ...r, precision: r.precision === null ? "—" : r.precision.toFixed(2) })));
      console.log(
        "precision = verified / (verified + refuted), from your own synthesis verdicts — " +
          "small samples mislead; treat as a trend, not a score.",
      );
      process.exit(EXIT.OK);
    }
    throw new UsageError(`Unknown outcomes subcommand "${sub ?? ""}". Use: outcomes record|show.`);
  }
  if (flags["no-cache"]) {
    console.error("--no-cache is no longer needed: the catalog is fetched on every run.");
  }
  const config = resolveConfig({ flags, env, cwd });
  // Fetched on every run (there is no cache), so the price is current.
  const catalog = await getModelsCatalog({ baseUrl: config.baseUrl });

  // Preflight: roster slugs must exist in the live catalog (slugs churn).
  // --verify only applies to the `models` subcommand — during `review` the
  // ACTUAL council roster must be validated, never a substitute list.
  const verifying = command === "models" && flags.verify !== undefined;
  const roster = verifying
    ? String(flags.verify).split(",").map((s) => s.trim()).filter(Boolean)
    : config.models;
  const { unknown } = validateSlugs(roster, catalog);
  if (unknown.length > 0) {
    for (const u of unknown) {
      console.error(
        `Unknown model slug: ${u.slug}` +
          (u.suggestions.length ? `\n  Did you mean: ${u.suggestions.join(", ")}` : ""),
      );
    }
    console.error("Fix the roster (--models / preset config) — the OpenRouter catalog changed.");
    process.exit(EXIT.USAGE);
  }

  // Leaving ZDR mode is never silent: say so, and say where the setting came from.
  if (command === "review" && !config.zdr) {
    console.error(
      `council: ZDR mode is OFF (${config.zdrSource}). This review may reach providers that retain data; no seat was checked against the ZDR list.`,
    );
  }

  // ZDR mode: the public list says which endpoints a ZDR-only account may use.
  // `review` fails closed — without the list nothing can be promised, so
  // nothing is sent. `models` is informational and only shows a "?" instead.
  /** @type {Map<string, import("./lib/openrouter.mjs").ZdrEndpoint[]>|undefined} */
  let zdrMap;
  if (config.zdr) {
    try {
      zdrMap = await getZdrEndpoints({ baseUrl: config.baseUrl });
    } catch (err) {
      const why = redactKeys(/** @type {Error} */ (err).message, env);
      if (command === "models") {
        console.error(`Warning: ${why}. The strict ZDR column shows "?".`);
      } else {
        throw new UsageError(
          `Could not read OpenRouter's ZDR endpoint list (${why}). ZDR mode is on, so no seat can be checked and nothing was sent. ` +
            `Retry, or re-run with --no-zdr only if this account allows data retention.`,
        );
      }
    }
  }
  if (command === "review" && zdrMap) {
    const pre = zdrPreflight({ models: config.models, zdrMap });
    if (!pre.pass) {
      throw new UsageError(
        `ZDR mode is on, and these council seats have no strict zero-data-retention endpoint on OpenRouter. Nothing was sent.\n` +
          [
            ...pre.safetyRetentionOnly.map((m) => `  - ${m}: only Safety Retention endpoints (a ZDR-only account may not use them)`),
            ...pre.notListed.map((m) => `  - ${m}: not on the ZDR endpoint list`),
            ...pre.ambiguous.map(
              (m) => `  - ${m}: its strict endpoints cannot be told apart from Safety Retention endpoints of the same provider, so a request cannot be limited to them`,
            ),
          ].join("\n") +
          `\nUse a strict-ZDR preset (default, code, prose, budget, crowd, max) or other seats; use --preset retention-ok on an account that ` +
          `allows Safety Retention; or re-run with --no-zdr if data retention is acceptable for this review.`,
      );
    }
  }

  if (command === "models") {
    const rows = roster.map((m) => {
      const info = catalog.get(m);
      return {
        model: m,
        context: info?.contextLength ?? 0,
        "in $/M": info ? (info.promptPrice * 1e6).toFixed(2) : "?",
        "out $/M": info ? (info.completionPrice * 1e6).toFixed(2) : "?",
        structured: info?.supportedParameters.includes("response_format") ? "yes" : "no",
        ...(config.zdr ? { "strict ZDR": zdrMap ? String(strictEndpoints(zdrMap, m).length) : "?" } : {}),
      };
    });
    console.log(verifying ? "Verifying slugs (--verify list, not a preset):" : `Preset: ${config.preset}`);
    console.table(rows);
    process.exit(EXIT.OK);
  }

  // ---- review ----
  const rubric = String(flags.rubric ?? "code");
  loadRubric(rubric); // preflight: unknown rubric is a usage error, not a mid-dispatch quorum failure
  if (config.quorum > config.models.length) {
    // A roster smaller than quorum is a guaranteed post-spend exit 2 — catch
    // it before any money moves.
    throw new UsageError(
      `Quorum (${config.quorum}) exceeds the council size (${config.models.length}) — the run could never ` +
        `synthesize. Lower it (--quorum ${config.models.length}) or add members.`,
    );
  }
  const input = gatherInput({ flags, positionals, cwd, env });
  const payloadRaw = assembleUserPayload(input.code, input.context);

  // Fit within the smallest KNOWN context window across the council (reserve
  // 20% for output/overhead). Catalog entries occasionally lack
  // context_length; a zero window would reject every payload, so unknown
  // windows are warned about and excluded instead.
  const knownContexts = config.models
    .map((m) => ({ m, context: catalog.get(m)?.contextLength ?? 0 }))
    .filter(({ m, context }) => {
      if (context > 0) return true;
      console.error(`Warning: no context_length in the catalog for ${m} — cannot enforce its window.`);
      return false;
    })
    .map(({ context }) => context);
  const minContext = knownContexts.length > 0 ? Math.min(...knownContexts) : Infinity;
  const fitted = fitPayload(payloadRaw, Math.floor(minContext * 0.8));
  if (!fitted.fits) {
    throw new UsageError(
      `Payload (~${estimateTokens(fitted.payload)} tokens after trimming) still exceeds the smallest ` +
        `council context window (${minContext}). Narrow the input: review a sub-range (--branch), ` +
        `specific files, or split the review.`,
    );
  }
  const payload = fitted.payload;

  // Expected output length per member: the model's own measured mean, else a
  // class default from the live catalog's reasoning support (see
  // assumedOutputTokens). Only moves the estimate — the hard cap below still
  // prices every member at maxOutputTokens.
  const outputTable = config.expectedOutputTokens;
  const assumedByModel = config.models.map((m) =>
    assumedOutputTokens({ model: m, catalog, table: outputTable }),
  );

  // In ZDR mode the request can only reach strict endpoints, so the estimate
  // and the hard cap are priced from those (median and dearest), not from the
  // catalog's cheapest endpoint. Everything else about a model is unchanged.
  const priceCatalog = zdrMap ? applyZdrPrices({ catalog, zdrMap, models: config.models }) : catalog;

  const estimate = estimateCost({
    payload,
    models: config.models,
    catalog: priceCatalog,
    outputTokensPerModel: outputTable.nonReasoningDefault,
    maxOutputTokens: config.maxOutputTokens,
    outputTokensByModel: Object.fromEntries(
      config.models.map((m, i) => [m, assumedByModel[i].tokens]),
    ),
  });

  if (zdrMap) {
    for (const w of contextWarnings({ models: config.models, zdrMap, inputTokens: estimate.inputTokens })) console.error(`Warning: ${w}`);
  }

  const estimateTable = config.models.map((m, i) => ({
    model: m,
    "input tok": estimate.perModel[i].inputTokens,
    "out tok": assumedByModel[i].tokens,
    "assumed from": assumedByModel[i].source,
    "est cost": USD(estimate.perModel[i].usd),
  }));

  if (flags["dry-run"]) {
    console.log(`Reviewing: ${input.description}  (rubric: ${rubric}, preset: ${config.preset})`);
    if (fitted.dropped.length) console.log(`Dropped generated files: ${fitted.dropped.join(", ")}`);
    if (fitted.truncated.length) console.log(`Truncated sections: ${fitted.truncated.length}`);
    console.table(estimateTable);
    console.log(
      `Estimated total: ${USD(estimate.totalUsd)}, worst case ${USD(estimate.worstCaseUsd)}  ` +
        `(hard cap ${USD(config.budgetUsd)} vs worst case, confirmation threshold ` +
        `${USD(config.confirmThresholdUsd)} vs estimate)`,
    );
    process.exit(EXIT.OK);
  }

  // Unpriced members (catalog pricing missing or zero — e.g. :free variants)
  // make the estimate meaningless; a $0 estimate must not slip past the
  // consent gate. Require explicit --yes to dispatch to them.
  const unpriced = estimate.perModel.filter((m) => !m.priced).map((m) => m.model);
  if (unpriced.length > 0 && !flags.yes) {
    console.error(
      `No catalog pricing for: ${unpriced.join(", ")} — the cost estimate cannot cover ` +
        `these members, so the confirmation gate cannot price this run. Nothing was sent. ` +
        `Confirm with your human partner, then re-run with --yes (or drop the unpriced models).`,
    );
    console.table(estimateTable);
    process.exit(EXIT.BUDGET);
  }

  // Budget gate — before any authenticated request.
  const gate = budgetGate({
    estimateUsd: estimate.totalUsd,
    worstCaseUsd: estimate.worstCaseUsd,
    budgetUsd: config.budgetUsd,
    confirmThresholdUsd: config.confirmThresholdUsd,
    yes: Boolean(flags.yes),
  });
  if (gate.outcome !== "proceed") {
    console.error(gate.message);
    console.table(estimateTable);
    process.exit(EXIT.BUDGET);
  }

  const { key: apiKey, source: apiKeySource } = resolveApiKey(env);
  if (!apiKey) {
    console.error(
      "No API key. Set AI_COUNCIL_OPENROUTER_API_KEY — the council's own variable, so it can hold a dedicated, " +
        "budget-capped key — or OPENROUTER_API_KEY as a fallback. Get a key at https://openrouter.ai/keys. Nothing was sent.",
    );
    process.exit(EXIT.AUTH);
  }
  console.error(
    apiKeySource === "OPENROUTER_API_KEY"
      ? "council: key from OPENROUTER_API_KEY (fallback) — set AI_COUNCIL_OPENROUTER_API_KEY to pin a dedicated key"
      : `council: key from ${apiKeySource}`,
  );

  const runDir = makeRunDir(cwd, env, config.outDir);
  const labels = anonymousLabels(config.models.length);
  writeFileSync(
    join(runDir, "roster-key.json"),
    JSON.stringify(Object.fromEntries(labels.map((l, i) => [l, config.models[i]]).sort()), null, 2),
    { mode: 0o600 },
  );
  writeFileSync(join(runDir, "input.txt"), payload, { mode: 0o600 });
  writeFileSync(
    join(runDir, "request-meta.json"),
    JSON.stringify(
      {
        description: input.description,
        rubric,
        preset: config.preset,
        models: config.models,
        estimate: { totalUsd: estimate.totalUsd, perModel: estimate.perModel },
        trimmed: { dropped: fitted.dropped, truncated: fitted.truncated },
        config: { ...config, presetsFile: undefined },
        startedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );

  console.log(`Dispatching to ${config.models.length} council members (${input.description}) ...`);

  // Personas are assigned by LABEL rank, never roster index — a
  // roster-indexed lens would let the synthesizer map lens → roster position
  // → model via request-meta.json's roster list.
  const sortedLabels = [...labels].sort();

  // The gate above covered one worst-case request per member; a retried
  // empty completion is a second one and must fit under the same hard cap.
  const retryAllowance = createRetryAllowance(config.budgetUsd, estimate.worstCaseUsd);

  const results = await Promise.allSettled(
    config.models.map(async (model, i) => {
      const info = catalog.get(model);
      const structured = Boolean(info?.supportedParameters.includes("response_format"));
      const temperature = info?.supportedParameters.includes("temperature") ? 0.2 : undefined;
      // Only send reasoning.effort to models that advertise support for it —
      // the catalog's supported_parameters is the only signal available
      // without a probe request, and sending it to an unsupporting model is
      // a 400, not a graceful ignore (would turn one bad seat into a failure).
      const reasoningSupported = Boolean(info?.supportedParameters.includes("reasoning"));
      // `payload` is the fitted/trimmed string — the same bytes the estimate
      // and input.txt are based on. Never rebuild from the untrimmed input.
      const messages = buildMessages({
        rubric,
        payload,
        structured,
        persona: flags.personas ? PERSONAS[sortedLabels.indexOf(labels[i]) % PERSONAS.length] : undefined,
      });
      const res = await chatCompletion({
        baseUrl: config.baseUrl,
        apiKey,
        // the other candidate key variable is key material too (redactKeys)
        redactAlso: API_KEY_VARS.map((name) => env[name]),
        model,
        messages,
        responseFormat: structured ? RESPONSE_FORMAT : undefined,
        temperature,
        timeoutMs: config.timeoutMs,
        maxTokens: config.maxOutputTokens, // must match the worst-case gate math
        reasoningEffort: reasoningSupported ? config.reasoningEffort : undefined,
        // provider.sort is a routing hint, not a model capability — safe to
        // send to every member regardless of supported_parameters.
        providerSort: config.providerSort,
        // ZDR mode: only ZDR endpoints, and none dearer than the one the
        // budget gate priced (so the cap holds even if the list changes).
        zdr: config.zdr,
        maxPrice: zdrMap ? maxPriceFor(model, zdrMap) : undefined,
        // provider.zdr is an OR with the account setting and still admits a
        // Safety Retention endpoint on an account that allows them; the
        // allowlist keeps every account on the strict endpoints.
        only: zdrMap ? allowedTags(model, zdrMap) : undefined,
        mayRetryEmpty: () =>
          retryAllowance.reserve(
            worstCaseRequestUsd({ model, inputTokens: estimate.inputTokens, catalog: priceCatalog, maxOutputTokens: config.maxOutputTokens }),
          ),
      });
      // The provider response echoes the model slug — scrub identity fields
      // before persisting under a label-named file (raw/ is a synthesis
      // input; roster-key.json is the only place identities live).
      const scrubbed = { .../** @type {Record<string, unknown>} */ (res.raw), model: undefined, provider: undefined };
      writeFileSync(join(runDir, "raw", `${labels[i]}.json`), JSON.stringify(scrubbed, null, 2), { mode: 0o600 });
      return { model, ...res };
    }),
  );

  /** @type {{model: string, review: import("./lib/schema.mjs").Review}[]} */
  const parsed = [];
  const manifest = {
    runDir,
    description: input.description,
    rubric,
    preset: config.preset,
    personas: Boolean(flags.personas),
    quorum: config.quorum,
    estimateUsd: estimate.totalUsd,
    actualUsd: 0,
    degraded: false,
    members: /** @type {Record<string, {status: string, model?: string, costUsd?: number, error?: string, parse?: string, diagnostics?: string}>} */ ({}),
    finishedAt: "",
  };

  // Per-member lines are buffered and printed sorted by label — printing in
  // roster order would de-anonymize labels by position (the estimate table
  // above lists models in roster order). Costs are model-keyed in costs.json,
  // never per-label: pricing differs by orders of magnitude across vendors,
  // so a per-label cost correlated against the per-model estimate would
  // de-anonymize just as surely as a name.
  /** @type {{label: string, line: string, err: boolean}[]} */
  const memberLines = [];
  /** @type {Record<string, number>} */
  const costsByModel = {};
  // failures/ keeps the unscrubbed evidence of what went wrong (provider,
  // generation id, finish_reason, usage) so a flaky seat can be diagnosed
  // after the run. It names models and providers, so it is NOT a synthesis
  // input — references/synthesis.md says not to open it, like roster-key.json.
  /** @param {string} label @param {unknown} record @returns {string} */
  const writeFailure = (label, record) => {
    mkdirSync(join(runDir, "failures"), { recursive: true, mode: 0o700 });
    const rel = join("failures", `${label}.json`);
    writeFileSync(join(runDir, rel), redactKeys(JSON.stringify(record, null, 2), env), { mode: 0o600 });
    return rel;
  };
  // Every attempt that got a 200 may have been billed — an empty completion
  // included — so a member's spend is the sum over its attempts.
  /** @param {import("./lib/openrouter.mjs").AttemptRecord[]} attempts */
  const spentOn = (attempts) =>
    attempts.reduce((sum, a) => sum + Number(/** @type {any} */ (a).response?.usage?.cost ?? 0), 0);
  results.forEach((result, i) => {
    const model = config.models[i];
    const label = labels[i];
    if (result.status === "rejected") {
      const msg = redactKeys(String(result.reason?.message ?? result.reason), env);
      const attempts = result.reason instanceof CompletionError ? result.reason.attempts : [];
      const diagnostics = writeFailure(label, { model, error: msg, attempts });
      const spent = spentOn(attempts);
      if (spent > 0) {
        manifest.actualUsd += spent;
        costsByModel[model] = spent;
      }
      // Failed members delivered no opinion — naming them carries no finding
      // bias, and the failure report needs the model to fix the roster.
      manifest.members[label] = { status: "failed", model, error: msg, diagnostics };
      memberLines.push({ label, line: `  ✗ ${model}: ${msg}`, err: true });
      return;
    }
    const { content, finishReason, attempts } = result.value;
    // A delivered member stays anonymous in the manifest, but if it needed a
    // retry or hit the output limit, every attempt goes to failures/ — a
    // recovered empty completion is exactly the evidence a flaky seat needs.
    const diagnostics =
      finishReason === "length" || attempts.length > 1
        ? writeFailure(label, { model, finishReason, attempts })
        : undefined;
    const cost = spentOn(attempts);
    manifest.actualUsd += cost;
    costsByModel[model] = cost;

    const extractedJson = extractJson(content);
    const validated = extractedJson.ok ? validateReview(extractedJson.value) : undefined;
    if (extractedJson.ok && validated?.ok) {
      writeFileSync(join(runDir, "reviews", `${label}.json`), JSON.stringify(validated.review, null, 2), { mode: 0o600 });
      parsed.push({ model: label, review: validated.review });
      manifest.members[label] = diagnostics ? { status: "ok", diagnostics } : { status: "ok" };
      memberLines.push({ label, line: `  ✓ ${label}: ${validated.review.findings.length} findings, verdict ${validated.review.verdict}`, err: false });
    } else {
      // The opinion is never discarded: keep the raw text for the synthesizer.
      writeFileSync(join(runDir, "reviews", `${label}.json`), JSON.stringify({ unstructured: content }, null, 2), { mode: 0o600 });
      let why = extractedJson.ok ? (validated && !validated.ok ? validated.error : "invalid review") : extractedJson.error;
      if (finishReason === "length") why += "; response truncated at max_tokens";
      manifest.members[label] = diagnostics ? { status: "parse_failed", parse: why, diagnostics } : { status: "parse_failed", parse: why };
      memberLines.push({ label, line: `  ⚠ ${label}: response kept as unstructured text (${why})`, err: true });
    }
  });
  manifest.members = Object.fromEntries(
    Object.entries(manifest.members).sort(([a], [b]) => a.localeCompare(b)),
  );
  for (const { line, err } of memberLines.sort((a, b) => a.label.localeCompare(b.label))) {
    (err ? console.error : console.log)(line);
  }

  // A 401 on every member is one broken key, not N flaky models — route it
  // to the documented auth exit so agents ask for a key fix instead of
  // falling back to a single-model review.
  const failures = Object.values(manifest.members).filter((m) => m.status === "failed");
  if (failures.length === results.length && failures.every((m) => /HTTP 401/.test(String(m.error)))) {
    console.error(`${apiKeySource} was rejected (HTTP 401 from every member). Nothing usable was returned — ask your human partner to check the key.`);
    process.exit(EXIT.AUTH);
  }

  // parse_failed members still delivered an opinion — they count toward quorum.
  const delivered = Object.values(manifest.members).filter((m) => m.status !== "failed").length;
  manifest.degraded = delivered < config.models.length;
  manifest.finishedAt = new Date().toISOString();

  if (parsed.length > 0) {
    // Cluster in label order, not roster order — insertion order survives
    // into clusters.json member lists, and roster order is public knowledge
    // (request-meta.json), so preserving it would de-anonymize by position.
    parsed.sort((a, b) => a.model.localeCompare(b.model));
    writeFileSync(join(runDir, "clusters.json"), JSON.stringify(clusterFindings(parsed), null, 2), { mode: 0o600 });
  }
  writeFileSync(join(runDir, "costs.json"), JSON.stringify(costsByModel, null, 2), { mode: 0o600 });

  // Which provider served each seat — for every member, not only failures
  // (the one record a ZDR audit can use). Model-keyed with no label, like
  // costs.json: a label next to a provider would de-anonymize the member.
  /** @type {Record<string, ReturnType<typeof servedRecord>>} */
  const providersByModel = {};
  results.forEach((result, i) => {
    const model = config.models[i];
    const attempts = result.status === "rejected"
      ? (result.reason instanceof CompletionError ? result.reason.attempts : [])
      : result.value.attempts;
    providersByModel[model] = servedRecord({ model, attempts, zdrMap });
  });
  writeFileSync(join(runDir, "providers.json"), JSON.stringify(providersByModel, null, 2), { mode: 0o600 });
  if (config.zdr) {
    for (const [model, rec] of Object.entries(providersByModel)) {
      if (rec.zdrStrict === false) {
        console.error(
          `ZDR: ${model} was served by ${rec.providers.join(", ")}, which is not a strict-ZDR endpoint for it. See providers.json in the run directory.`,
        );
      } else if (rec.zdrStrict === null && rec.providers.length > 0) {
        console.error(
          `ZDR: could not confirm which endpoint served ${model} (${rec.providers.join(", ")}): that provider also has a Safety Retention endpoint for it. ` +
            `The request was limited to the strict endpoints' tags. See providers.json in the run directory.`,
        );
      }
    }
  }
  writeFileSync(join(runDir, "manifest.json"), JSON.stringify(manifest, null, 2), { mode: 0o600 });

  console.log(
    `\n${delivered}/${config.models.length} members delivered. ` +
      `Actual cost ${USD(manifest.actualUsd)} (estimated ${USD(estimate.totalUsd)}).`,
  );
  console.log(`RUN_DIR=${runDir}`);

  if (delivered < config.quorum) {
    console.error(
      `Quorum not met (${delivered} < ${config.quorum}). Do not synthesize from this run alone — ` +
        `report the failure and ask your human partner how to proceed (fewer members, another preset, or retry later).`,
    );
    process.exit(EXIT.QUORUM);
  }
  process.exit(EXIT.OK);
}

main().catch((err) => {
  if (err instanceof UsageError) {
    console.error(redactKeys(err.message, process.env));
    process.exit(EXIT.USAGE);
  }
  console.error(redactKeys(err?.stack ?? String(err), process.env));
  process.exit(EXIT.USAGE);
});
