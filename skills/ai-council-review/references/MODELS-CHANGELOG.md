# Models changelog

Model rosters are **external dependencies**: OpenRouter slugs, prices, and
capabilities change on a schedule this skill does not control. A roster swap
can change every result the skill produces while looking like a patch bump
to the skill itself — so roster history lives here, separate from
`CHANGELOG.md`, hand-written at update time, and never generated. Newest
first. Each entry carries the date, the exact swap, the trigger (measured
failure, price change, deprecation, or a scheduled review), and the
verification command output.

## 2026-12-22 — ZDR roster: Gemini and the seats without a strict-ZDR endpoint leave every preset but the new `retention-ok`

**Trigger:** the council has to work on an OpenRouter account that allows only
zero-data-retention providers. On OpenRouter's public ZDR endpoint list
(`GET /api/v1/endpoints/zdr`, read 2026-12-22: 1,179 endpoints, 418 models) an
endpoint with `safety_retention: true` does not count: a ZDR-only account may
not use it. Strict ZDR means `safety_retention: false`. Against that rule the
previous rosters could not run:

- `google/gemini-3.1-pro-preview` (and `gemini-3-flash-preview`): all endpoints
  are Safety Retention (Google on Vertex), so 0 strict endpoints.
- `qwen/qwen3.8-flash`, `qwen/qwen3.8-max-0902`, `anthropic/claude-fable-5.1`:
  no ZDR endpoint at all.
- `tencent/hy4-preview`: no longer in the catalog, so `crowd` failed on every
  account.
- `openai/gpt-5.3-codex`, `gpt-5.5`, `gpt-6-astra`: exactly one strict endpoint
  each (Azure). They stay; the seat has no fallback endpoint.

**Swap:**

- `default`, `code`: `google/gemini-3.1-pro-preview` out, `moonshotai/kimi-k3.1-pro`
  in (38 strict endpoints, one run so far: 3 of 4 findings verified). `openai/gpt-5.3-codex`,
  `z-ai/glm-5.3-flash` and `deepseek/deepseek-v4-flash` stay.
- `prose`: the same swap.
- `budget`: `qwen/qwen3.8-flash` out, `qwen/qwen4-35b-a3b` in (13 strict endpoints, unmeasured).
- `crowd`: `budget`'s three plus `thinkingmachines/inkling-2-small`, `minimax/minimax-m3.1-flash`,
  `mistralai/mistral-5-flash` (all unmeasured; `mistral-5-flash` has one endpoint and is a preview).
- `max`: `anthropic/claude-opus-5` to `anthropic/claude-opus-5.5` (Bedrock and Vertex, 4.00/20.00:
  newer and cheaper); `gemini-3.1-pro-preview` out, `moonshotai/kimi-k3.1-pro` in;
  `openai/gpt-6-astra` stays. `claude-opus-5.6` has no ZDR endpoint yet.
- New preset `retention-ok`: the former `default` roster including Gemini (measured: 12 of 12 runs
  delivered since 2026-11-01), for an account that allows Safety Retention. Its `presetPolicy`
  turns ZDR mode off; on a ZDR-only account the preflight cannot be used with it.
- `flagship` removed: its seats `claude-fable-5.1` and `qwen3.8-max-0902` have no ZDR endpoint and
  `gemini-3.1-pro-preview` is Safety Retention only; a strict-ZDR version would duplicate `max`.
- `smoke` unchanged.

**Tried and rejected:** `deepseek/deepseek-v4.1-flash-1214` for `deepseek/deepseek-v4-flash`. On a
~55k-token diff it returned no answer in 4 of 4 attempts (two runs, `reasoning.effort` medium and low):
`finish_reason: length`, 24,000 of 24,000 completion tokens spent on reasoning, empty `content`, about
$0.06 billed per attempt. All four attempts were served by the same provider on its priority tier, so
the failure is not shown to hold on the other 58 strict endpoints; the skill cannot pin a provider per
request. `deepseek/deepseek-v4-flash` stays: 12 of 13 runs delivered since 2026-11-01, with the lowest
measured precision of the roster (0.54).

**Measured:** the proposed `code` roster on a ~55k-token diff cost $0.71 against an estimate of $0.25
(`kimi-k3.1-pro` wrote 20,668 tokens against 9,000 assumed, and the rejected DeepSeek seat was billed
$0.15 for empty answers; $0.56 without it). The `expectedOutputTokens` entry for `kimi-k3.1-pro` is
20,000 from that run.

**Verification** (`council.mjs models --verify`, 2026-12-22; `strict ZDR` counts the strict endpoints
on the public list, the check is live):

```
┌─────────┬────────────────────────────────────┬─────────┬─────────┬─────────┬────────────┬────────────┐
│ (index) │ model                              │ context │ in $/M  │ out $/M │ structured │ strict ZDR │
├─────────┼────────────────────────────────────┼─────────┼─────────┼─────────┼────────────┼────────────┤
│ 0       │ 'openai/gpt-5.3-codex'             │ 400000  │ '1.75'  │ '14.00' │ 'yes'      │ '1'        │
│ 1       │ 'openai/gpt-5.5'                   │ 1050000 │ '5.00'  │ '30.00' │ 'yes'      │ '1'        │
│ 2       │ 'openai/gpt-6-astra'               │ 1050000 │ '10.00' │ '50.00' │ 'yes'      │ '1'        │
│ 3       │ 'anthropic/claude-opus-5.5'        │ 1000000 │ '4.00'  │ '20.00' │ 'yes'      │ '2'        │
│ 4       │ 'moonshotai/kimi-k3.1-pro'         │ 1048576 │ '0.23'  │ '8.99'  │ 'yes'      │ '38'       │
│ 5       │ 'z-ai/glm-5.3-flash'               │ 1048576 │ '0.11'  │ '0.60'  │ 'yes'      │ '41'       │
│ 6       │ 'deepseek/deepseek-v4-flash'       │ 1048576 │ '0.09'  │ '0.18'  │ 'yes'      │ '6'        │
│ 7       │ 'qwen/qwen4-35b-a3b'               │ 1048576 │ '0.02'  │ '0.15'  │ 'yes'      │ '13'       │
│ 8       │ 'thinkingmachines/inkling-2-small' │ 1048576 │ '0.15'  │ '0.50'  │ 'yes'      │ '12'       │
│ 9       │ 'minimax/minimax-m3.1-flash'       │ 1048576 │ '0.15'  │ '0.60'  │ 'yes'      │ '10'       │
│ 10      │ 'mistralai/mistral-5-flash'        │ 1048576 │ '0.08'  │ '0.24'  │ 'yes'      │ '1'        │
│ 11      │ 'google/gemini-3.1-pro-preview'    │ 1048576 │ '2.00'  │ '12.00' │ 'yes'      │ '0'        │
└─────────┴────────────────────────────────────┴─────────┴─────────┴─────────┴────────────┴────────────┘
```

Live check of the ZDR request fields on a ZDR-only key, `smoke` preset on a
tiny diff: 1 of 1 delivered (`deepseek-v4-flash`), $0.0003. The request with
`provider.only` set to the strict tags was accepted, and `providers.json`
recorded a strict endpoint (priority tier, `finishReason` stop, `zdrStrict`
true).

The catalog prices above are each model's cheapest endpoint. On a ZDR account the request can only
reach strict endpoints, which cost more for some seats (`kimi-k3.1-pro` input 0.23 in the catalog,
up to 5.00 on strict endpoints), so the dispatcher prices a ZDR run from those endpoints.

## 2026-11-01 — no roster change; prices refreshed, two failure patterns recorded

**Trigger:** the scheduled monthly model review.

**Swap:** none. All 13 pinned slugs are live; no `expiration_date` is set on
any of them, including the three `-preview` ids.

**Measured (11 real runs, October 2026):** `deepseek/deepseek-v4-flash`
returned an empty completion in 4 runs; `z-ai/glm-5.3-flash` ended at the
24k `max_tokens` limit in 3 runs (opinion kept as unstructured text). Quorum
held in every run. No swap: each seat still delivered in at least 7 of 11
runs, and the DeepSeek failures left no evidence to tell a model fault from
a provider fault. The 0.5.0 dispatch change keeps that evidence
(`failures/`) and retries an empty completion once; decide on a swap from
that data. GLM timeouts: 0 of 11, down from 4 of 4 in September — the 0.4.0
fix held.

**Price changes** (in/out $/M): `deepseek-v4-flash` 0.04/0.08 → 0.09/0.18;
`glm-5.3-flash` 0.15/0.50 → 0.02/0.18; `qwen3.8-27b` 0.42/3.00 → 0.15/1.88.
All other seats unchanged.

## 2026-09-20 — roster overhaul: `default` becomes the code roster, new `prose`/`crowd`/`flagship` presets, astra into `max`, grok out of `budget`

**Trigger:** the first scheduled monthly model review (`docs/launchd-agents.md`
→ `li.kiste.ai-council-model-review-due`), run early at maintainer request.

**Swap:**

- `default` now carries the former `code` roster (`openai/gpt-5.3-codex` in
  place of `openai/gpt-5.5`) — code review is the normal use case for this
  skill, and the codex seat is also cheaper. The former `default` roster
  survives as the new `prose` preset.
- `budget`: `x-ai/grok-4.3` out, `qwen/qwen3.8-flash` in — three seats kept
  (not two), because `quorum: 2` means a two-seat preset fails on any single
  member failure.
- New `crowd` preset: `budget`'s three seats plus `qwen/qwen3.8-27b`,
  `tencent/hy4-preview`, `google/gemini-3-flash-preview` — six seats, five
  vendors (Alibaba twice), many-weak-independent-opinions rather than
  one-strong-seat-per-vendor. `crowd` was first drafted with
  `tencent/hunyuan-a13b-instruct` in this seat and approved before anyone
  checked context windows: `council.mjs` fits the payload to the *smallest*
  context window across the council (`council.mjs:299`, calling
  `fitPayload` in `lib/input.mjs`) before dispatch,
  and hunyuan's 131,072-token window — 8× smaller than every other seated
  model — was silently capping all six members' input at 131k, defeating
  what `crowd` is for. Caught before merge; swapped for `tencent/hy4-preview`
  (1,048,576 ctx, $0.83/$2.50) before this roster ever shipped. Effective
  cap is now 1,000,000 exactly, set by `qwen3.8-flash`/`qwen3.8-27b`, not by
  the Tencent seat. `crowd` input rises from $1.12/M to $1.81/M as a result.
- `max`: `openai/gpt-5.5` → `openai/gpt-6-astra` (upgrade, not an added seat —
  keeps one seat per vendor).
- New `flagship` preset: `openai/gpt-6-astra`, `anthropic/claude-fable-5.1`,
  `google/gemini-3.1-pro-preview`, `qwen/qwen3.8-max-0902`.

**Verification** (`council.mjs models --verify`, 2026-09-20):

```
┌─────────┬─────────────────────────────────┬─────────┬─────────┬─────────┬────────────┐
│ (index) │ model                           │ context │ in $/M  │ out $/M │ structured │
├─────────┼─────────────────────────────────┼─────────┼─────────┼─────────┼────────────┤
│ 0       │ 'openai/gpt-5.3-codex'          │ 400000  │ '1.75'  │ '14.00' │ 'yes'      │
│ 1       │ 'openai/gpt-5.5'                │ 1050000 │ '5.00'  │ '30.00' │ 'yes'      │
│ 2       │ 'openai/gpt-6-astra'            │ 1050000 │ '10.00' │ '50.00' │ 'yes'      │
│ 3       │ 'anthropic/claude-fable-5.1'    │ 1000000 │ '10.00' │ '50.00' │ 'yes'      │
│ 4       │ 'anthropic/claude-opus-4.8'     │ 1000000 │ '5.00'  │ '25.00' │ 'yes'      │
│ 5       │ 'google/gemini-3.1-pro-preview' │ 1048576 │ '2.00'  │ '12.00' │ 'yes'      │
│ 6       │ 'google/gemini-3-flash-preview' │ 1048576 │ '0.50'  │ '3.00'  │ 'yes'      │
│ 7       │ 'deepseek/deepseek-v4-flash'    │ 1048576 │ '0.04'  │ '0.07'  │ 'yes'      │
│ 8       │ 'z-ai/glm-5.3-flash'            │ 1310720 │ '0.09'  │ '0.30'  │ 'yes'      │
│ 9       │ 'qwen/qwen3.8-flash'            │ 1000000 │ '0.15'  │ '0.47'  │ 'yes'      │
│ 10      │ 'qwen/qwen3.8-27b'              │ 1000000 │ '0.20'  │ '2.55'  │ 'yes'      │
│ 11      │ 'qwen/qwen3.8-max-0902'         │ 1000000 │ '2.00'  │ '6.00'  │ 'yes'      │
│ 12      │ 'tencent/hy4-preview'           │ 1048576 │ '0.83'  │ '2.50'  │ 'yes'      │
└─────────┴─────────────────────────────────┴─────────┴─────────┴─────────┴────────────┘
```

(Row 12 was re-verified after `tencent/hunyuan-a13b-instruct` was swapped for
`tencent/hy4-preview` in the `crowd` seat — see above; all other rows are the
original 2026-09-20 verification.)

All 13 slugs resolved against the live OpenRouter catalog with structured
output support. Full reasoning, both rounds of the decision, and rejected
alternatives: PR that introduced this entry.

## 2026-09-20 — `deepseek-v4-pro` → `deepseek-v4-flash`, `glm-5.2` → `glm-5.3-flash` (PR #101)

**Trigger:** measured failure. A `code` preset run on a ~30k-token diff hit
a 240 s timeout on `deepseek/deepseek-v4-pro` and an empty completion from
`z-ai/glm-5.2` — the council degraded to 2 of 4 delivered members on a
single run.

**Swap:** every preset carrying `deepseek/deepseek-v4-pro` or `z-ai/glm-5.2`
moved to `deepseek/deepseek-v4-flash` and `z-ai/glm-5.3-flash` respectively.

**Verification** (`council.mjs models --verify`, 2026-09-20):

```
┌─────────┬──────────────────────────────┬─────────┬────────┬─────────┬────────────┐
│ (index) │ model                        │ context │ in $/M │ out $/M │ structured │
├─────────┼──────────────────────────────┼─────────┼────────┼─────────┼────────────┤
│ 0       │ 'deepseek/deepseek-v4-flash' │ 1048576 │ '0.04' │ '0.07'  │ 'yes'      │
│ 1       │ 'z-ai/glm-5.3-flash'         │ 1310720 │ '0.09' │ '0.30'  │ 'yes'      │
└─────────┴──────────────────────────────┴─────────┴────────┴─────────┴────────────┘
```

Both slugs verified live and support structured output; both are also
cheaper than the models they replaced.
