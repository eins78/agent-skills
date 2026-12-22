// @ts-check
/**
 * Config resolution for ai-council-review.
 *
 * Precedence (highest wins):
 *   CLI flags > AI_COUNCIL_* env vars > repo .ai-council.json
 *   > ~/.config/ai-council-review/config.json > references/presets.json
 *
 * All layers are plain JSON so resolution needs zero dependencies. The fully
 * resolved config is snapshotted into each run's request-meta.json.
 */

import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Absolute path to the skill root (parent of scripts/). */
export const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Error type for bad usage/config/input — mapped to exit code 1 without a stack trace. */
export class UsageError extends Error {}

/**
 * @typedef {object} ResolvedConfig
 * @property {string[]} models   final council roster (slugs)
 * @property {string} preset     preset name the roster came from ("custom" for --models)
 * @property {number} budgetUsd  hard cap; WORST-CASE cost (all members exhausting max_tokens) above this refuses outright, even with --yes
 * @property {number} confirmThresholdUsd  estimate above this requires --yes
 * @property {number} timeoutMs  per-model request timeout
 * @property {string|undefined} reasoningEffort  reasoning.effort sent to models that support it ("none" disables)
 * @property {string|undefined} providerSort  provider.sort routing hint (e.g. "throughput")
 * @property {boolean} zdr  zero-data-retention mode (default on): every seat must have a strict-ZDR endpoint, requests carry provider.zdr and provider.only, cost is priced from those endpoints. The repo file can tighten this, never loosen it.
 * @property {string} zdrSource  where the zdr decision came from ("--no-zdr", "AI_COUNCIL_ZDR", ".ai-council.json", "user config", "preset <name>", "default"), for the notice printed when it is off
 * @property {{nonReasoningDefault: number, reasoningDefault: number, models: Record<string, number>}} expectedOutputTokens  per-model cost-estimate basis (mean output tokens); the models map merges across all layers
 * @property {number} maxOutputTokens  max_tokens per request; worst-case cost basis
 * @property {number} quorum     minimum successful members for a usable run
 * @property {string} baseUrl    OpenRouter API base URL
 * @property {string|undefined} outDir  explicit run-dir override
 * @property {{presets: Record<string, string[]>}} presetsFile parsed presets.json
 */

/** @returns {{presets: Record<string, string[]>, [k: string]: unknown}} */
export function loadPresetsFile() {
  const raw = readFileSync(join(SKILL_DIR, "references", "presets.json"), "utf8");
  return JSON.parse(raw);
}

/**
 * @param {string} file
 * @returns {Record<string, unknown>|undefined}
 */
function readJsonIfExists(file) {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new UsageError(`Invalid JSON in ${file}: ${/** @type {Error} */ (err).message}`);
  }
}

/** @param {string} cwd @returns {string|undefined} git toplevel, if inside a repo */
export function gitToplevel(cwd) {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

/**
 * @param {unknown} v
 * @param {string} what
 * @returns {boolean}
 */
function parseBool(v, what) {
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(s)) return true;
  if (["0", "false", "no", "off"].includes(s)) return false;
  throw new UsageError(`Invalid ${what}: ${String(v)} (use 1 or 0)`);
}

/**
 * ZDR mode and where the decision came from.
 *
 * The repo file `.ai-council.json` is part of the material under review, so it
 * may tighten ZDR (`zdr: true`) but never loosen it: its `zdr: false`, its
 * `presetPolicy`, the policy of a preset whose roster it redefines, and the
 * policy of a preset that the repo file itself selected (`preset`) are all
 * ignored. Turning ZDR off takes a flag, the environment, the user's own
 * config, or the policy of a preset the person running the council chose.
 *
 * @param {object} o
 * @param {Record<string, string|boolean|undefined>} o.flags
 * @param {NodeJS.ProcessEnv} o.env
 * @param {Record<string, unknown>} o.repoConfig
 * @param {Record<string, unknown>} o.userConfig
 * @param {Record<string, unknown>} o.presetsFile
 * @param {string} o.preset
 * @returns {{zdr: boolean, source: string}}
 */
function resolveZdr({ flags, env, repoConfig, userConfig, presetsFile, preset }) {
  // Which layer chose the preset: when it was the repo file, no policy may loosen anything.
  const presetFromRepo =
    preset !== "custom" && flags.preset === undefined && env.AI_COUNCIL_PRESET === undefined && repoConfig.preset !== undefined;
  if (flags.zdr && flags["no-zdr"]) throw new UsageError("--zdr and --no-zdr contradict each other.");
  if (flags["no-zdr"]) return { zdr: false, source: "--no-zdr" };
  if (flags.zdr) return { zdr: true, source: "--zdr" };
  if (env.AI_COUNCIL_ZDR !== undefined) return { zdr: parseBool(env.AI_COUNCIL_ZDR, "AI_COUNCIL_ZDR"), source: "AI_COUNCIL_ZDR" };
  if (repoConfig.zdr !== undefined && parseBool(repoConfig.zdr, "zdr in .ai-council.json")) return { zdr: true, source: ".ai-council.json" };
  if (userConfig.zdr !== undefined) return { zdr: parseBool(userConfig.zdr, "zdr in the user config"), source: "user config" };
  /** @type {Record<string, {zdr?: unknown}>} */
  const policy = {
    .../** @type {Record<string, {zdr?: unknown}>} */ (presetsFile.presetPolicy ?? {}),
    .../** @type {Record<string, {zdr?: unknown}>} */ (userConfig.presetPolicy ?? {}),
  };
  const repoRedefinesRoster = /** @type {Record<string, unknown>} */ (repoConfig.presets ?? {})[preset] !== undefined;
  if (preset !== "custom" && !presetFromRepo && !repoRedefinesRoster && policy[preset]?.zdr !== undefined) {
    return { zdr: parseBool(policy[preset].zdr, `presetPolicy.${preset}.zdr`), source: `preset ${preset}` };
  }
  return { zdr: presetsFile.zdr === undefined ? true : parseBool(presetsFile.zdr, "zdr in presets.json"), source: "default" };
}

/**
 * Merge config layers and resolve the council roster.
 *
 * @param {object} opts
 * @param {Record<string, string|boolean|undefined>} opts.flags parsed CLI flags
 * @param {NodeJS.ProcessEnv} opts.env
 * @param {string} opts.cwd
 * @returns {ResolvedConfig}
 */
export function resolveConfig({ flags, env, cwd }) {
  const presetsFile = loadPresetsFile();

  const xdgConfig = env.XDG_CONFIG_HOME || join(homedir(), ".config");
  const userConfig = readJsonIfExists(join(xdgConfig, "ai-council-review", "config.json")) ?? {};

  const toplevel = gitToplevel(cwd);
  const repoConfigPath = toplevel ? join(toplevel, ".ai-council.json") : join(cwd, ".ai-council.json");
  const repoConfig = readJsonIfExists(repoConfigPath) ?? {};

  /** Pick the first defined value across layers for a scalar setting. */
  const pick = (/** @type {string} */ flagName, /** @type {string} */ envName, /** @type {string} */ key) => {
    if (flags[flagName] !== undefined) return flags[flagName];
    if (env[envName] !== undefined) return env[envName];
    if (repoConfig[key] !== undefined) return repoConfig[key];
    if (userConfig[key] !== undefined) return userConfig[key];
    return presetsFile[key];
  };

  const num = (/** @type {unknown} */ v, /** @type {string} */ what) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new UsageError(`Invalid ${what}: ${String(v)}`);
    return n;
  };

  // Expected output lengths for the cost estimate. The two defaults follow the
  // scalar precedence — the highest layer that sets the key wins (bundled
  // fallbacks 3000/9000). The per-model map MERGES across all three layers, so
  // a repo .ai-council.json can calibrate one model without restating the rest.
  // Deliberately no CLI flag and no env variable: these are measured data, not
  // a per-run knob.
  /** The `expectedOutputTokens` object of one layer (empty when unset); its values are checked by num() below. */
  const eot = (/** @type {Record<string, unknown>} */ layer) =>
    /** @type {{nonReasoningDefault?: unknown, reasoningDefault?: unknown, models?: Record<string, unknown>}} */ (
      layer.expectedOutputTokens ?? {}
    );
  const [repoEot, userEot, presetsEot] = [eot(repoConfig), eot(userConfig), eot(presetsFile)];
  const expectedOutputTokens = {
    nonReasoningDefault: num(
      repoEot.nonReasoningDefault ?? userEot.nonReasoningDefault ?? presetsEot.nonReasoningDefault ?? 3000,
      "expectedOutputTokens.nonReasoningDefault",
    ),
    reasoningDefault: num(
      repoEot.reasoningDefault ?? userEot.reasoningDefault ?? presetsEot.reasoningDefault ?? 9000,
      "expectedOutputTokens.reasoningDefault",
    ),
    /** @type {Record<string, number>} */
    models: Object.fromEntries(
      Object.entries({ ...presetsEot.models, ...userEot.models, ...repoEot.models }).map(([slug, n]) => [
        slug,
        num(n, `expectedOutputTokens.models for ${slug}`),
      ]),
    ),
  };

  // Roster: --models wins over --preset wins over configured/default preset.
  /** @type {string[]} */
  let models;
  /** @type {string} */
  let preset;
  const mergedPresets = {
    ...presetsFile.presets,
    .../** @type {Record<string, string[]>} */ (userConfig.presets ?? {}),
    .../** @type {Record<string, string[]>} */ (repoConfig.presets ?? {}),
  };
  const modelsFlag = flags.models ?? env.AI_COUNCIL_MODELS;
  if (modelsFlag) {
    models = String(modelsFlag).split(",").map((s) => s.trim()).filter(Boolean);
    preset = "custom";
  } else {
    preset = String(pick("preset", "AI_COUNCIL_PRESET", "preset") ?? "default");
    models = mergedPresets[preset];
    if (!models) {
      throw new UsageError(
        `Unknown preset "${preset}". Available: ${Object.keys(mergedPresets).join(", ")}`,
      );
    }
  }
  if (models.length === 0) throw new UsageError("Council roster is empty.");

  // ZDR mode: on unless something says otherwise. Precedence: --zdr/--no-zdr >
  // AI_COUNCIL_ZDR > repo/user `zdr` > the policy of the chosen preset (only
  // retention-ok turns it off) > on. A custom --models roster has no preset
  // policy, so it is always ZDR-checked unless a flag or setting says no.
  const { zdr, source: zdrSource } = resolveZdr({ flags, env, repoConfig, userConfig, presetsFile, preset });
  const dupes = models.filter((m, i) => models.indexOf(m) !== i);
  if (dupes.length > 0) {
    // Manifest entries and raw/reviews filenames are keyed by slug — a
    // duplicate would silently overwrite its twin and skew quorum counts.
    throw new UsageError(`Duplicate model slug(s) in council roster: ${[...new Set(dupes)].join(", ")}`);
  }

  return {
    models,
    preset,
    budgetUsd: num(pick("budget", "AI_COUNCIL_BUDGET_USD", "budgetUsd"), "budget"),
    confirmThresholdUsd: num(
      pick("confirm-threshold", "AI_COUNCIL_CONFIRM_THRESHOLD_USD", "confirmThresholdUsd"),
      "confirm threshold",
    ),
    timeoutMs: flags.timeout !== undefined
      ? num(flags.timeout, "timeout") * 1000
      : num(pick("timeout-ms", "COUNCIL_TIMEOUT_MS", "timeoutMs"), "timeout"),
    reasoningEffort: /** @type {string|undefined} */ (
      pick("reasoning-effort", "AI_COUNCIL_REASONING_EFFORT", "reasoningEffort")
    ),
    providerSort: /** @type {string|undefined} */ (
      pick("provider-sort", "AI_COUNCIL_PROVIDER_SORT", "providerSort")
    ),
    zdr,
    zdrSource,
    expectedOutputTokens,
    maxOutputTokens: num(pick("max-output-tokens", "AI_COUNCIL_MAX_OUTPUT_TOKENS", "maxOutputTokens") ?? 24000, "maxOutputTokens"),
    quorum: num(pick("quorum", "AI_COUNCIL_QUORUM", "quorum"), "quorum"),
    baseUrl: String(env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1"),
    outDir: flags.out !== undefined ? String(flags.out) : undefined,
    presetsFile: { presets: mergedPresets },
  };
}
