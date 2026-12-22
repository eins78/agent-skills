// @ts-check
/**
 * Minimal OpenRouter client. Zero dependencies: native fetch + AbortController.
 *
 * Security invariant: the API key must never appear in anything this module
 * throws, logs, or returns. Every error path goes through redact().
 */

const ATTRIBUTION_HEADERS = {
  "HTTP-Referer": "https://github.com/eins78/agent-skills",
  "X-Title": "ai-council-review",
};

/**
 * Replace any occurrence of the API key in a string with a placeholder.
 * @param {string} text
 * @param {string|undefined} apiKey
 */
export function redact(text, apiKey) {
  if (!apiKey) return text;
  return text.split(apiKey).join("sk-or-***");
}

/**
 * @typedef {object} ModelInfo
 * @property {string} id
 * @property {number} contextLength
 * @property {number} promptPrice     USD per token
 * @property {number} completionPrice USD per token
 * @property {string[]} supportedParameters
 * @property {number} [worstPromptPrice]     USD per token at the dearest endpoint the request may be routed to (set from the ZDR list; the hard cap prices at this, the estimate at promptPrice)
 * @property {number} [worstCompletionPrice] same, for output tokens
 */

/**
 * One endpoint of the public ZDR list (`GET /endpoints/zdr`).
 *
 * @typedef {object} ZdrEndpoint
 * @property {string} provider        provider name, as a completion response reports it ("provider")
 * @property {string} tag             endpoint tag, e.g. "morph/fast" (tier and region)
 * @property {number} promptPrice     USD per token
 * @property {number} completionPrice USD per token
 * @property {number} contextLength   tokens this endpoint accepts
 * @property {boolean} strict         true only when `safety_retention` is explicitly false and the endpoint has a tag: usable on a ZDR-only account. A Safety Retention endpoint is on the list too, but such an account may not use it, and a missing or unknown value (or no tag, which cannot be allowlisted) counts as not strict.
 */

/**
 * Fetch the public ZDR endpoint list, grouped by model slug. Never cached,
 * no auth required, like the catalog. Throws when the list cannot be read:
 * a caller that must enforce ZDR fails closed on that.
 *
 * @param {object} opts
 * @param {string} opts.baseUrl
 * @returns {Promise<Map<string, ZdrEndpoint[]>>}
 */
export async function getZdrEndpoints({ baseUrl }) {
  const res = await fetch(`${baseUrl}/endpoints/zdr`, { headers: { ...ATTRIBUTION_HEADERS } });
  if (!res.ok) {
    throw new Error(`Failed to fetch the ZDR endpoint list: HTTP ${res.status} ${res.statusText}`);
  }
  const payload = /** @type {{data?: unknown}} */ (await res.json());
  // A body that is not a list must not read as "no endpoints at all"; the caller fails closed on the throw.
  if (!Array.isArray(payload?.data)) {
    throw new Error("The ZDR endpoint list is malformed (data is not a list)");
  }
  /** @type {Map<string, ZdrEndpoint[]>} */
  const byModel = new Map();
  for (const entry of payload.data) {
    const e = /** @type {any} */ (entry);
    if (!e?.model_id) continue;
    const list = byModel.get(e.model_id) ?? [];
    list.push({
      provider: String(e.provider_name ?? ""),
      tag: String(e.tag ?? ""),
      promptPrice: Number(e.pricing?.prompt ?? 0),
      completionPrice: Number(e.pricing?.completion ?? 0),
      contextLength: Number(e.context_length ?? 0),
      // Fail closed: only an explicit false is strict, and only with a tag the
      // request can allowlist. A missing, null or odd value is treated as
      // Safety Retention, so the preflight refuses the seat.
      strict: e.safety_retention === false && typeof e.tag === "string" && e.tag !== "",
    });
    byModel.set(e.model_id, list);
  }
  return byModel;
}

/**
 * Fetch the public model catalog. Never cached: the price must be current on
 * every run. No auth required — safe to call before any key check for
 * --dry-run flows.
 *
 * @param {object} opts
 * @param {string} opts.baseUrl
 * @returns {Promise<Map<string, ModelInfo>>}
 */
export async function getModelsCatalog({ baseUrl }) {
  const res = await fetch(`${baseUrl}/models`, { headers: { ...ATTRIBUTION_HEADERS } });
  if (!res.ok) {
    throw new Error(`Failed to fetch model catalog: HTTP ${res.status} ${res.statusText}`);
  }
  const payload = /** @type {{data: unknown[]}} */ (await res.json());

  /** @type {Map<string, ModelInfo>} */
  const catalog = new Map();
  for (const entry of payload.data ?? []) {
    const m = /** @type {any} */ (entry);
    if (!m?.id) continue;
    catalog.set(m.id, {
      id: m.id,
      contextLength: Number(m.context_length ?? 0),
      promptPrice: Number(m.pricing?.prompt ?? 0),
      completionPrice: Number(m.pricing?.completion ?? 0),
      supportedParameters: Array.isArray(m.supported_parameters) ? m.supported_parameters : [],
    });
  }
  return catalog;
}

/**
 * Validate roster slugs against the catalog; suggest near-misses for typos
 * and renamed/deprecated models (slugs churn often on OpenRouter).
 *
 * @param {string[]} models
 * @param {Map<string, ModelInfo>} catalog
 * @returns {{ok: string[], unknown: {slug: string, suggestions: string[]}[]}}
 */
export function validateSlugs(models, catalog) {
  /** @type {string[]} */
  const ok = [];
  /** @type {{slug: string, suggestions: string[]}[]} */
  const unknown = [];
  const all = [...catalog.keys()];
  for (const slug of models) {
    if (catalog.has(slug)) {
      ok.push(slug);
    } else {
      const vendor = slug.split("/")[0];
      const stem = (slug.split("/")[1] ?? "").replace(/[-.\d]+$/, "");
      const suggestions = all
        .filter((id) => id.startsWith(`${vendor}/`) && (stem === "" || id.includes(stem)))
        .slice(0, 5);
      unknown.push({ slug, suggestions });
    }
  }
  return { ok, unknown };
}

/**
 * What one request attempt left behind, kept so a failed member can be
 * diagnosed after the run: the parsed response body when there was one
 * (finish_reason, usage, generation id, provider), otherwise the HTTP status
 * and body text, or the network/timeout error. API-key-redacted.
 *
 * @typedef {{response: unknown} | {httpStatus: number, body: string} | {error: string}} AttemptRecord
 */

/** Cap on stored error-body text per attempt — enough for any provider error JSON. */
const ATTEMPT_BODY_LIMIT = 20_000;

/**
 * A failed completion, carrying every attempt so the caller can persist the
 * evidence. `message` keeps the historical prefixes ("HTTP 404 from …",
 * "Empty completion from …", "Timeout after …") — the manifest and the
 * skill's documentation match on them.
 */
export class CompletionError extends Error {
  /**
   * @param {string} message
   * @param {AttemptRecord[]} attempts
   */
  constructor(message, attempts) {
    super(message);
    this.name = "CompletionError";
    this.attempts = attempts;
    /** Text already received when a streamed completion failed midway ("" otherwise). */
    this.partial = "";
  }
}

/**
 * Why a 200 response carried no content, in the provider's own terms: a
 * reasoning model that spends its whole output budget thinking ends with
 * finish_reason "length" and an empty content field.
 * @param {any} json
 */
function emptyDetail(json) {
  const parts = [`finish_reason=${json?.choices?.[0]?.finish_reason ?? "unknown"}`];
  const reasoning = json?.usage?.completion_tokens_details?.reasoning_tokens;
  const completion = json?.usage?.completion_tokens;
  if (completion !== undefined) parts.push(`completion_tokens=${completion}`);
  if (reasoning !== undefined) parts.push(`reasoning_tokens=${reasoning}`);
  return parts.join(", ");
}

/**
 * An allowlist must never read as "no restriction": an empty one is a caller
 * bug (a seat that reached the request without a usable tag), so it throws
 * instead of being left out of the body.
 * @param {string[]} only
 * @returns {string[]}
 */
function checkedOnly(only) {
  if (only.length === 0) throw new Error("provider.only is empty: refusing to send a request without its allowlist");
  return only;
}

/**
 * One chat completion with per-request timeout and a single retry on 429/5xx,
 * on network errors, and on an empty completion (a 200 with no content, which
 * some providers return intermittently). 400/401/404 fail fast: they are
 * configuration errors, retrying cannot help. Every failure is thrown as a
 * CompletionError carrying the attempts it saw.
 *
 * @param {object} opts
 * @param {string} opts.baseUrl
 * @param {string} opts.apiKey
 * @param {string} opts.model
 * @param {{role: string, content: string}[]} opts.messages
 * @param {object|undefined} opts.responseFormat json_schema response_format, if the model supports it
 * @param {number|undefined} opts.temperature
 * @param {number} opts.timeoutMs
 * @param {number} [opts.maxTokens]
 * @param {string} [opts.reasoningEffort] reasoning.effort value — caller must gate this on the
 *   model's `supported_parameters` including "reasoning"; sending it to a model that doesn't
 *   support it is a 400, not a graceful ignore
 * @param {string} [opts.providerSort] provider.sort value (e.g. "throughput") — a routing hint,
 *   not a model capability, so it is safe to send unconditionally
 * @param {boolean} [opts.zdr] send provider.zdr: true — the request is routed only to ZDR endpoints. It
 *   combines with an account or guardrail ZDR setting as an OR; it never loosens one.
 * @param {{prompt: number, completion: number}} [opts.maxPrice] provider.max_price in USD per million
 *   tokens: no endpoint dearer than this is used
 * @param {string[]} [opts.only] provider.only: an allowlist of endpoint tags. With `zdr` it keeps a
 *   request on strict-ZDR endpoints even on an account that also allows Safety Retention endpoints
 *   (provider.zdr alone would admit those there).
 * @param {(string|undefined)[]} [opts.redactAlso] further secrets to redact from every record and
 *   message, e.g. an API key that is set in the environment but not the one being sent
 * @param {() => boolean} [opts.mayRetryEmpty] asked before retrying an empty completion; return
 *   false to fail instead (the retry may bill a second full request). Omitted: always retry.
 * @returns {Promise<{content: string, finishReason: string, usage: {prompt_tokens?: number, completion_tokens?: number, cost?: number}, raw: unknown, attempts: AttemptRecord[]}>}
 */
export async function chatCompletion(opts) {
  const { baseUrl, apiKey, model, messages, responseFormat, temperature, timeoutMs, reasoningEffort, providerSort } = opts;
  /** @type {Record<string, unknown>} */
  const body = {
    model,
    messages,
    // Generous ceiling: reasoning models spend completion tokens on thinking
    // before the JSON; 8k proved too tight in live runs (finish_reason=length).
    max_tokens: opts.maxTokens ?? 24000,
    usage: { include: true },
  };
  if (responseFormat) body.response_format = responseFormat;
  if (temperature !== undefined) body.temperature = temperature;
  if (reasoningEffort) body.reasoning = { effort: reasoningEffort };
  /** @type {Record<string, unknown>} */
  const provider = {};
  if (responseFormat) provider.require_parameters = true;
  if (providerSort) provider.sort = providerSort;
  if (opts.zdr) provider.zdr = true;
  if (opts.maxPrice) provider.max_price = opts.maxPrice;
  if (opts.only !== undefined) provider.only = checkedOnly(opts.only);
  if (Object.keys(provider).length > 0) body.provider = provider;

  // Redact every candidate key, not only the one sent: callers pass the
  // others in `redactAlso` (key material present in the environment).
  const secrets = [apiKey, ...(opts.redactAlso ?? [])];
  /** @param {string} text @returns {string} */
  const scrub = (text) => {
    for (const key of secrets) text = redact(text, key);
    return text;
  };
  /** @type {AttemptRecord[]} */
  const attempts = [];
  /** @param {string} message */
  const fail = (message) => new CompletionError(scrub(message), attempts);

  /** @type {string|undefined} */
  let lastMessage;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      // jittered 2–8s backoff before the single retry (env override for
      // tests — explicit parse so "0" is honored, not treated as unset)
      const raw = Number(process.env.COUNCIL_RETRY_BACKOFF_MS ?? NaN);
      const backoff = Number.isFinite(raw) && raw >= 0 ? raw : 2000 + Math.random() * 6000;
      await new Promise((r) => setTimeout(r, backoff));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      /** @type {Response} */
      let res;
      try {
        res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            ...ATTRIBUTION_HEADERS,
          },
          body: JSON.stringify(body),
        });
      } catch (err) {
        const e = /** @type {Error} */ (err);
        if (e.name === "AbortError") throw e;
        attempts.push({ error: scrub(e.message) });
        lastMessage = e.message; // network-level: allow the one retry
        continue;
      }

      // Redact BEFORE any slice: a cut through an echoed key leaves a
      // fragment that exact-match redaction can no longer recognize.
      if (!res.ok) {
        const text = scrub(await res.text().catch(() => ""));
        attempts.push({ httpStatus: res.status, body: text.slice(0, ATTEMPT_BODY_LIMIT) });
        if (res.status === 429 || res.status >= 500) {
          lastMessage = `HTTP ${res.status} from ${model}: ${text.slice(0, 500)}`;
          continue; // retryable
        }
        throw fail(`HTTP ${res.status} from ${model} (not retryable): ${text.slice(0, 500)}`);
      }

      // Read text first: a 200 carrying an HTML error page or broken JSON
      // must still leave its status and body in the attempt record.
      const text = await res.text();
      /** @type {any} */
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        const clean = scrub(text);
        attempts.push({ httpStatus: res.status, body: clean.slice(0, ATTEMPT_BODY_LIMIT) });
        lastMessage = `Malformed response from ${model} (HTTP ${res.status}, not JSON): ${clean.slice(0, 200)}`;
        continue; // as before: allow the one retry
      }
      attempts.push({ response: JSON.parse(scrub(JSON.stringify(json))) });
      // OpenRouter can return 200 with an error payload (e.g. moderation)
      if (json.error) {
        throw fail(`API error from ${model}: ${scrub(JSON.stringify(json.error)).slice(0, 500)}`);
      }
      const content = json.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.length === 0) {
        lastMessage = `Empty completion from ${model} (${emptyDetail(json)})`;
        // An empty completion can be billed in full, so its retry is a second
        // charge the budget gate must have room for — the caller decides.
        if (attempt === 0 && opts.mayRetryEmpty && !opts.mayRetryEmpty()) {
          throw fail(`${lastMessage}; not retried: no budget headroom for a second attempt`);
        }
        continue; // intermittent on some providers: allow the one retry
      }
      return {
        content,
        finishReason: String(json.choices?.[0]?.finish_reason ?? "unknown"),
        usage: json.usage ?? {},
        raw: json,
        attempts,
      };
    } catch (err) {
      if (err instanceof CompletionError) throw err;
      const e = /** @type {Error} */ (err);
      if (e.name === "AbortError") {
        attempts.push({ error: `timeout after ${timeoutMs} ms` });
        throw fail(`Timeout after ${Math.round(timeoutMs / 1000)}s waiting for ${model}`);
      }
      // a connection dropped mid-body, or similar: allow the one retry
      attempts.push({ error: scrub(e.message) });
      lastMessage = e.message;
    } finally {
      clearTimeout(timer);
    }
  }
  throw fail(lastMessage ?? `Request to ${model} failed`);
}

/** Internal signal: a retryable error arrived inside the stream before any text. */
class StreamRetry extends Error {}

/**
 * One STREAMED chat completion: `onText` receives each text delta as it
 * arrives. Same failure classes as chatCompletion (400/401/404 fail fast;
 * one retry after 429/5xx/network error/empty completion), with one added
 * rule: once text has reached `onText` there is no retry, because a second
 * attempt would repeat text the caller already showed. A failure after
 * partial text throws a CompletionError whose `partial` holds that text.
 * `timeoutMs` bounds one whole attempt (not idle time).
 *
 * Used by ai-review (one reviewer, text output, no JSON schema).
 *
 * @param {object} opts
 * @param {string} opts.baseUrl
 * @param {string} opts.apiKey
 * @param {string} opts.model
 * @param {{role: string, content: string}[]} opts.messages
 * @param {number|undefined} [opts.temperature]
 * @param {number} opts.timeoutMs
 * @param {number} [opts.maxTokens]
 * @param {string} [opts.reasoningEffort] gate on the model's `supported_parameters` including "reasoning"
 * @param {string} [opts.providerSort]
 * @param {boolean} [opts.zdr] see chatCompletion
 * @param {{prompt: number, completion: number}} [opts.maxPrice] see chatCompletion
 * @param {string[]} [opts.only] see chatCompletion
 * @param {string} [opts.appTitle] X-Title attribution header (default: ai-council-review)
 * @param {(string|undefined)[]} [opts.redactAlso]
 * @param {(delta: string) => void} opts.onText
 * @param {() => boolean} [opts.mayRetryEmpty] asked before retrying an empty completion
 * @returns {Promise<{content: string, finishReason: string, usage: {prompt_tokens?: number, completion_tokens?: number, cost?: number}, attempts: AttemptRecord[]}>}
 */
export async function chatCompletionStream(opts) {
  const { baseUrl, apiKey, model, messages, temperature, timeoutMs, reasoningEffort, providerSort, onText } = opts;
  /** @type {Record<string, unknown>} */
  const body = {
    model,
    messages,
    max_tokens: opts.maxTokens ?? 24000,
    stream: true,
    usage: { include: true },
  };
  if (temperature !== undefined) body.temperature = temperature;
  if (reasoningEffort) body.reasoning = { effort: reasoningEffort };
  /** @type {Record<string, unknown>} */
  const provider = {};
  if (providerSort) provider.sort = providerSort;
  if (opts.zdr) provider.zdr = true;
  if (opts.maxPrice) provider.max_price = opts.maxPrice;
  if (opts.only !== undefined) provider.only = checkedOnly(opts.only);
  if (Object.keys(provider).length > 0) body.provider = provider;

  const secrets = [apiKey, ...(opts.redactAlso ?? [])];
  /** @param {string} text @returns {string} */
  const scrub = (text) => {
    for (const key of secrets) text = redact(text, key);
    return text;
  };
  /** @type {AttemptRecord[]} */
  const attempts = [];
  /** @param {string} message @param {string} [partial] */
  const fail = (message, partial = "") => {
    const err = new CompletionError(scrub(message), attempts);
    err.partial = partial;
    return err;
  };

  /** @type {string|undefined} */
  let lastMessage;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      const raw = Number(process.env.COUNCIL_RETRY_BACKOFF_MS ?? NaN);
      const backoff = Number.isFinite(raw) && raw >= 0 ? raw : 2000 + Math.random() * 6000;
      await new Promise((r) => setTimeout(r, backoff));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let text = "";
    let finishReason = "unknown";
    /** @type {{prompt_tokens?: number, completion_tokens?: number, cost?: number}} */
    let usage = {};
    try {
      /** @type {Response} */
      let res;
      try {
        res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            ...ATTRIBUTION_HEADERS,
            ...(opts.appTitle ? { "X-Title": opts.appTitle } : {}),
          },
          body: JSON.stringify(body),
        });
      } catch (err) {
        const e = /** @type {Error} */ (err);
        if (e.name === "AbortError") throw e;
        attempts.push({ error: scrub(e.message) });
        lastMessage = e.message;
        continue;
      }

      if (!res.ok) {
        const errText = scrub(await res.text().catch(() => ""));
        attempts.push({ httpStatus: res.status, body: errText.slice(0, ATTEMPT_BODY_LIMIT) });
        if (res.status === 429 || res.status >= 500) {
          lastMessage = `HTTP ${res.status} from ${model}: ${errText.slice(0, 500)}`;
          continue;
        }
        throw fail(`HTTP ${res.status} from ${model} (not retryable): ${errText.slice(0, 500)}`);
      }
      if (!res.body) throw fail(`No response body from ${model}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let done = false;
      /** @param {string} line */
      const handleLine = (line) => {
        // SSE comment lines (": OPENROUTER PROCESSING") are keep-alives.
        if (!line.startsWith("data:")) return;
        const data = line.slice(5).trim();
        if (data === "") return;
        if (data === "[DONE]") {
          done = true;
          return;
        }
        /** @type {any} */
        let json;
        try {
          json = JSON.parse(data);
        } catch {
          return; // a malformed chunk is skipped, not fatal
        }
        if (json.error) {
          const code = Number(json.error.code);
          const err = fail(`API error from ${model}: ${scrub(JSON.stringify(json.error)).slice(0, 500)}`, text);
          // retryable only while nothing has been shown yet
          if (text !== "" || !(code === 429 || code >= 500)) throw err;
          lastMessage = err.message;
          throw new StreamRetry();
        }
        const choice = json.choices?.[0];
        const delta = choice?.delta?.content;
        if (typeof delta === "string" && delta.length > 0) {
          text += delta;
          onText(delta);
        }
        if (choice?.finish_reason) finishReason = String(choice.finish_reason);
        if (json.usage) usage = json.usage;
      };
      while (!done) {
        const { value, done: eof } = await reader.read();
        if (eof) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf("\n")) !== -1) {
          handleLine(buffer.slice(0, nl).replace(/\r$/, ""));
          buffer = buffer.slice(nl + 1);
        }
      }
      if (buffer.trim() !== "") handleLine(buffer.trim());
      attempts.push({ response: { finish_reason: finishReason, usage, chars: text.length } });

      if (text === "") {
        lastMessage = `Empty completion from ${model} (finish_reason=${finishReason})`;
        if (attempt === 0 && opts.mayRetryEmpty && !opts.mayRetryEmpty()) {
          throw fail(`${lastMessage}; not retried: no budget headroom for a second attempt`);
        }
        continue;
      }
      return { content: text, finishReason, usage, attempts };
    } catch (err) {
      if (err instanceof StreamRetry) continue;
      if (err instanceof CompletionError) throw err;
      const e = /** @type {Error} */ (err);
      if (e.name === "AbortError") {
        attempts.push({ error: `timeout after ${timeoutMs} ms` });
        throw fail(`Timeout after ${Math.round(timeoutMs / 1000)}s waiting for ${model}`, text);
      }
      attempts.push({ error: scrub(e.message) });
      lastMessage = e.message;
      // the connection dropped: a retry is safe only if nothing was shown
      if (text !== "") throw fail(`Stream from ${model} broke after partial text: ${e.message}`, text);
    } finally {
      clearTimeout(timer);
      // Close the connection of an attempt we are leaving (a retry, an error
      // chunk, a parse failure); on success the stream is already finished.
      controller.abort();
    }
  }
  throw fail(lastMessage ?? `Request to ${model} failed`);
}
