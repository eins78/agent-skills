// @ts-check
/**
 * Zero-data-retention (ZDR) layer of the council: which seats can run on a
 * ZDR-only OpenRouter account, what they cost there, and which provider
 * actually served them.
 *
 * The facts come from OpenRouter's public ZDR endpoint list
 * (`GET /endpoints/zdr`, see `getZdrEndpoints`). An endpoint counts as
 * *strict* ZDR when the list says `safety_retention: false`. A Safety
 * Retention endpoint (Google on Vertex, for one) is on the list too, but a
 * ZDR-only account may not use it, so it never counts here.
 *
 * Why this is more than sending `provider.zdr: true`: that flag is an OR with
 * the account setting and still admits Safety Retention endpoints on an
 * account that allows them. The preflight below is what makes a ZDR-only
 * account and a normal one behave the same: a seat with no strict endpoint is
 * refused before any request is sent.
 *
 * Council only: `ai-review` does not import this file, so it is not in the
 * shared-library list (.dev/scripts/sync-shared-lib.sh).
 */

/** @typedef {import("./openrouter.mjs").ZdrEndpoint} ZdrEndpoint */
/** @typedef {import("./openrouter.mjs").ModelInfo} ModelInfo */
/** @typedef {import("./openrouter.mjs").AttemptRecord} AttemptRecord */

/** A payload above this share of an endpoint's window may not fit with the reserved output. */
const CONTEXT_SHARE = 0.8;

/**
 * @param {Map<string, ZdrEndpoint[]>} zdrMap
 * @param {string} model
 * @returns {ZdrEndpoint[]}
 */
export function strictEndpoints(zdrMap, model) {
  return (zdrMap.get(model) ?? []).filter((e) => e.strict);
}

/**
 * The endpoint tags a seat's request may be routed to (`provider.only`): its
 * strict endpoints, each tag once. `provider.zdr` alone is an OR with the
 * account setting and still admits a Safety Retention endpoint on an account
 * that allows them; this allowlist is what keeps a normal account on the same
 * endpoints a ZDR-only account would use.
 *
 * A tag is dropped when it is ambiguous: when it equals a Safety Retention
 * tag of the same model, or is the base of one (`openai` next to
 * `openai/fast`). A bare provider slug may match all of that provider's
 * variants, including the Safety Retention one, so it cannot be trusted as a
 * strict-only allowlist entry. A seat left with no unambiguous tag is refused
 * by `zdrPreflight`.
 *
 * @param {string} model
 * @param {Map<string, ZdrEndpoint[]>} zdrMap
 * @returns {string[]}
 */
export function allowedTags(model, zdrMap) {
  const retainTags = (zdrMap.get(model) ?? []).filter((e) => !e.strict).map((e) => e.tag);
  const ambiguous = (/** @type {string} */ tag) => retainTags.some((r) => r === tag || r.startsWith(`${tag}/`));
  return [...new Set(strictEndpoints(zdrMap, model).map((e) => e.tag).filter((t) => t !== "" && !ambiguous(t)))];
}

/**
 * Which seats can run in ZDR mode: at least one strict endpoint, and at least
 * one tag the request can allowlist without also matching a Safety Retention
 * endpoint (see `allowedTags`).
 *
 * @param {object} opts
 * @param {string[]} opts.models
 * @param {Map<string, ZdrEndpoint[]>} opts.zdrMap
 * @returns {{pass: boolean, ok: string[], safetyRetentionOnly: string[], notListed: string[], ambiguous: string[]}}
 */
export function zdrPreflight({ models, zdrMap }) {
  /** @type {string[]} */
  const ok = [];
  /** @type {string[]} */
  const safetyRetentionOnly = [];
  /** @type {string[]} */
  const notListed = [];
  /** @type {string[]} */
  const ambiguous = [];
  for (const model of models) {
    if (strictEndpoints(zdrMap, model).length > 0) {
      if (allowedTags(model, zdrMap).length > 0) ok.push(model);
      else ambiguous.push(model);
    } else if ((zdrMap.get(model) ?? []).length > 0) safetyRetentionOnly.push(model);
    else notListed.push(model);
  }
  return { pass: safetyRetentionOnly.length === 0 && notListed.length === 0 && ambiguous.length === 0, ok, safetyRetentionOnly, notListed, ambiguous };
}

/** @param {number[]} xs non-empty */
function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * The catalog price is the cheapest endpoint for a model; on a ZDR account
 * the request may only reach strict endpoints, which can cost several times
 * more (a `fast` tier, a single dear provider). This returns a copy of the
 * catalog in which each listed seat is priced from its strict endpoints: the
 * median for the expected cost, the highest for the worst case the hard cap
 * checks. The input catalog is not changed. A seat with no strict endpoint
 * keeps its catalog entry (the preflight refuses it anyway).
 *
 * @param {object} opts
 * @param {Map<string, ModelInfo>} opts.catalog
 * @param {Map<string, ZdrEndpoint[]>} opts.zdrMap
 * @param {string[]} opts.models
 * @returns {Map<string, ModelInfo>}
 */
export function applyZdrPrices({ catalog, zdrMap, models }) {
  const out = new Map(catalog);
  for (const model of models) {
    const info = catalog.get(model);
    const strict = strictEndpoints(zdrMap, model);
    if (!info || strict.length === 0) continue;
    out.set(model, {
      ...info,
      promptPrice: median(strict.map((e) => e.promptPrice)),
      completionPrice: median(strict.map((e) => e.completionPrice)),
      worstPromptPrice: Math.max(...strict.map((e) => e.promptPrice)),
      worstCompletionPrice: Math.max(...strict.map((e) => e.completionPrice)),
    });
  }
  return out;
}

/**
 * USD per million tokens, cleaned of float noise and rounded UP so the
 * dearest strict endpoint itself is never excluded by the ceiling.
 * @param {number} perToken
 */
function perMillion(perToken) {
  return Math.ceil(Number((perToken * 1e6 * 1e9).toPrecision(12))) / 1e9;
}

/**
 * `provider.max_price` for one seat: the dearest strict endpoint, in USD per
 * million tokens. The request cannot cost more per token than the worst case
 * the budget gate priced, even if an endpoint is added or re-priced later.
 *
 * @param {string} model
 * @param {Map<string, ZdrEndpoint[]>} zdrMap
 * @returns {{prompt: number, completion: number}|undefined}
 */
export function maxPriceFor(model, zdrMap) {
  const strict = strictEndpoints(zdrMap, model);
  if (strict.length === 0) return undefined;
  return {
    prompt: perMillion(Math.max(...strict.map((e) => e.promptPrice))),
    completion: perMillion(Math.max(...strict.map((e) => e.completionPrice))),
  };
}

/**
 * The catalog states one context window per model, but strict endpoints can
 * be smaller (262,144 tokens against 1,048,576 for several of the roster's
 * seats). The request may be routed to the smaller one. Warn, do not refuse:
 * the router may well pick a large one.
 *
 * @param {object} opts
 * @param {string[]} opts.models
 * @param {Map<string, ZdrEndpoint[]>} opts.zdrMap
 * @param {number} opts.inputTokens estimated payload tokens
 * @returns {string[]}
 */
export function contextWarnings({ models, zdrMap, inputTokens }) {
  /** @type {string[]} */
  const warnings = [];
  for (const model of models) {
    const sized = strictEndpoints(zdrMap, model).filter((e) => e.contextLength > 0);
    if (sized.length === 0) continue;
    const smallest = sized.reduce((a, b) => (b.contextLength < a.contextLength ? b : a));
    if (inputTokens > smallest.contextLength * CONTEXT_SHARE) {
      warnings.push(
        `${model}: the payload is about ${inputTokens.toLocaleString("en-US")} tokens, but its smallest ZDR endpoint ` +
          `(${smallest.provider}) takes ${smallest.contextLength.toLocaleString("en-US")}. The request may be routed there and fail.`,
      );
    }
  }
  return warnings;
}

/**
 * What served one seat, from every attempt it made. Written model-keyed to
 * providers.json, with no member label (the same rule as costs.json: a label
 * next to a provider would de-anonymize the member).
 *
 * `zdrStrict`: true when every response came from a provider that has only
 * strict endpoints for that model; false when one came from a provider that
 * has none (or only Safety Retention ones); null when it cannot be told: no
 * response, no ZDR list, or a provider that has both a strict and a Safety
 * Retention endpoint for the model (a response names the provider, not the
 * endpoint). `provider.only` makes the last case unlikely; the record does
 * not pretend to know.
 *
 * @param {object} opts
 * @param {string} opts.model
 * @param {AttemptRecord[]} opts.attempts
 * @param {Map<string, ZdrEndpoint[]>|undefined} opts.zdrMap
 * @returns {{providers: string[], serviceTiers: string[], generationIds: string[], finishReason: string|null, zdrStrict: boolean|null}}
 */
export function servedRecord({ model, attempts, zdrMap }) {
  /** @type {any[]} */
  const responses = attempts.flatMap((a) => ("response" in a && a.response ? [/** @type {any} */ (a.response)] : []));
  const providers = responses.map((r) => r.provider).filter((p) => typeof p === "string" && p !== "");
  const serviceTiers = responses.map((r) => r.service_tier).filter((t) => typeof t === "string");
  const generationIds = responses.map((r) => r.id).filter((i) => typeof i === "string");
  const last = responses.at(-1);
  const finishReason = typeof last?.choices?.[0]?.finish_reason === "string" ? last.choices[0].finish_reason : null;
  /** @type {boolean|null} */
  let zdrStrict = null;
  if (zdrMap && providers.length > 0) {
    const listed = zdrMap.get(model) ?? [];
    const strictNames = new Set(listed.filter((e) => e.strict).map((e) => e.provider.toLowerCase()));
    const retainNames = new Set(listed.filter((e) => !e.strict).map((e) => e.provider.toLowerCase()));
    const verdicts = providers.map((p) => {
      const name = String(p).toLowerCase();
      const strict = strictNames.has(name);
      const retains = retainNames.has(name);
      if (strict && !retains) return true;
      if (strict && retains) return null; // cannot tell the endpoint from the provider name
      return false;
    });
    zdrStrict = verdicts.includes(false) ? false : verdicts.includes(null) ? null : true;
  }
  return { providers, serviceTiers, generationIds, finishReason, zdrStrict };
}
