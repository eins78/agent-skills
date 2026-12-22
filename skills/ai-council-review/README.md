# AI Council Review Skill

## Purpose

Council review: ~4 frontier models from different vendors review a PR, plan
doc, or files independently and in parallel via the OpenRouter API; the
orchestrating agent synthesizes agreements and dissents in-session and
verifies top findings against the actual repository. For high-stakes changes
where `ai-review`'s single second opinion is not enough.

**Tier:** Publishable — reusable across projects and machines.

## Shared library — `ai-review` copies `scripts/lib/`

`ai-review` runs on the same OpenRouter library as this skill. **The files in `scripts/lib/` here are canonical; the council wins.** `skills/ai-review/scripts/lib/` holds byte-for-byte copies of `config`, `openrouter`, `budget`, `input`, `prompts` and `schema`, so that `ai-review` works when installed alone.

- **Always keep the copies in sync.** Edit the library here only. Then run `pnpm run sync:lib` (copies these files over the copies) and commit both skills' `scripts/lib/` together. Never edit the copies by hand.
- **`pnpm run validate` fails on any drift** (`.dev/scripts/sync-shared-lib.sh --check`); CI runs it on every pull request.
- A change to a shared file therefore reaches `ai-review` too: run `pnpm run test:council` and `pnpm run test:review`, and bump both skills in the changeset. `chatCompletionStream` (in `openrouter.mjs`) is used only by `ai-review`; its tests are `tests/stream.test.mjs`.
- To share another file, add it to `SHARED` in the sync script.

Details and the reasoning: [`../ai-review/README.md`](../ai-review/README.md).

## Components

```
ai-council-review/
├── SKILL.md                    # orchestration workflow, consent note, critical rules
├── README.md                   # this file
├── jsconfig.json               # checkJs+strict type-checking config (dev-time)
├── scripts/
│   ├── council.mjs             # CLI entry: review | models
│   └── lib/
│       ├── config.mjs          # config precedence, presets, UsageError
│       ├── openrouter.mjs      # fetch client: catalog and ZDR-list fetch, retry/timeout, redact()
│       ├── budget.mjs          # token/cost estimate, budget gate
│       ├── input.mjs           # diff/PR/file gathering, auto-context, trim ladder
│       ├── prompts.mjs         # message assembly from rubric files
│       ├── schema.mjs          # findings JSON schema + lenient extractor
│       ├── cluster.mjs         # conservative pre-clustering + fingerprints
│       ├── outcomes.mjs        # per-member outcome archive (record/aggregate)
│       └── zdr.mjs             # ZDR mode: strict endpoints, preflight, allowlist, ZDR pricing, served-provider record (council only, not shared with ai-review)
├── references/
│   ├── synthesis.md            # the synthesis protocol (the skill's core value)
│   ├── report-template.md      # report.md structure
│   ├── presets.json            # council rosters + default thresholds (data, not code)
│   └── prompts/                # code-review.md, plan-review.md, document-review.md
└── tests/
    ├── fixtures/               # synthetic sample responses + tiny-diff.patch
    ├── extract.test.mjs        # offline: JSON extraction ladder
    ├── cluster.test.mjs        # offline: dedup merges, dissent preserved
    ├── budget.test.mjs         # offline: estimate math, gate arithmetic
    ├── dispatch.test.mjs       # mock OpenRouter server (node:http)
    ├── outcomes.test.mjs       # offline: outcome archive record/show
    ├── stream.test.mjs         # offline: the streamed completion ai-review uses
    ├── zdr.test.mjs            # offline: strict-ZDR rule, preflight, allowlist, ZDR pricing, provider record, config precedence, presets
    └── live-smoke.test.mjs     # optional live test, skips without key
```

## Dependencies

| Dependency | Required | Install |
|---|---|---|
| Node.js >= 20 | Yes | `brew install node` |
| `AI_COUNCIL_OPENROUTER_API_KEY` | For dispatch (not for `--dry-run`/`models`); falls back to `OPENROUTER_API_KEY` | <https://openrouter.ai/keys> |
| npm packages | **None** | — (zero runtime dependencies by design) |
| `gh` CLI | Only for `--pr` mode | `brew install gh` |

## Usage

See SKILL.md for the agent workflow. Quick reference:

```bash
# roster + live pricing
node scripts/council.mjs models

# spend-free estimate for a branch diff
node scripts/council.mjs review --branch main --dry-run

# dispatch a plan review with explicit consent to a $2 estimate
node scripts/council.mjs review docs/plan.md --rubric plan --yes

# custom council, custom cap
node scripts/council.mjs review --pr 42 --models openai/gpt-5.5,z-ai/glm-5.3-flash --budget 2

# ZDR mode is on by default; these two leave it, after your human partner agreed
node scripts/council.mjs review --branch main --preset retention-ok
node scripts/council.mjs review --branch main --no-zdr

# record synthesis outcomes for a run; show the per-model archive
node scripts/council.mjs outcomes record --run RUN_DIR --json '{"member-A": {"verified": 2, "refuted": 1, "uncertain": 0}}'
node scripts/council.mjs outcomes show
```

Exit codes: `0` ok · `1` usage/input · `2` quorum failed · `3` budget-blocked
(nothing sent) · `4` API key missing. Env vars:
`AI_COUNCIL_OPENROUTER_API_KEY` (fallback: `OPENROUTER_API_KEY`),
`OPENROUTER_BASE_URL`, `COUNCIL_TIMEOUT_MS`, `COUNCIL_RETRY_BACKOFF_MS`,
`AI_COUNCIL_{MODELS,PRESET,BUDGET_USD,CONFIRM_THRESHOLD_USD,QUORUM,REASONING_EFFORT,PROVIDER_SORT,ZDR}`,
`REVIEW_BASE_BRANCH`, `XDG_STATE_HOME`.

## Council rosters

Rosters live in `references/presets.json` (data, not code) and are repeated
here and in `tests/live-smoke.test.mjs` (which pins the `smoke` seat); they
move together on a roster change. Full swap history, with triggers and
verification output, is in `references/MODELS-CHANGELOG.md` — models are
external dependencies and sit outside this skill's semver contract, so their
history is tracked separately from `CHANGELOG.md` below.

These tables are hand-kept against `presets.json`; nothing enforces the
sync. Prices, context windows and strict-ZDR endpoint counts were re-checked
against the live catalog and ZDR list on 2026-12-22 (`council.mjs models
--verify`). A generator (e.g. `council.mjs models --markdown`) is a reasonable
follow-up if this drifts.

**Every preset except `retention-ok` is strict-ZDR**: each seat has at least
one endpoint that OpenRouter's public ZDR list marks `safety_retention:
false`, so the roster runs on an account that allows only zero-data-retention
providers. The prices below are the catalog's (each model's cheapest
endpoint); the strict-ZDR range is what a ZDR run can actually be charged,
and the dispatcher prices a run from it (see "ZDR mode" under Design
Decisions). "Strict endpoints" counts the endpoints a ZDR-only account may
use.

### Presets

**`default`** / **`code`** — code review, the normal use case for this skill; identical rosters, `code` kept as the explicit name.

| Slug | Vendor | in/out $/M (catalog) | in/out $/M (strict ZDR) | Strict endpoints | Context (catalog / smallest strict) |
|---|---|---|---|---|---|
| `openai/gpt-5.3-codex` | OpenAI | 1.75 / 14.00 | 1.75 / 14.00 | 1 (Azure) | 400,000 / 400,000 |
| `moonshotai/kimi-k3.1-pro` | Moonshot | 0.23 / 8.99 | 0.23-5.00 / 5.00-25.00 | 38 | 1,048,576 / 262,144 |
| `deepseek/deepseek-v4-flash` | DeepSeek | 0.09 / 0.18 | 0.07-0.21 / 0.14-0.56 | 6 | 1,048,576 / 1,048,576 |
| `z-ai/glm-5.3-flash` | Z-AI | 0.11 / 0.60 | 0.04-0.40 / 0.13-1.30 | 41 | 1,048,576 / 524,288 |
| **Total (catalog)** | | **2.18 / 23.77** | | | |

**`prose`** — `default` with `gpt-5.5` in the OpenAI seat; for plan docs and prose, where a codex-tuned seat is a downgrade.

| Slug | Vendor | in/out $/M (catalog) | in/out $/M (strict ZDR) | Strict endpoints | Context (catalog / smallest strict) |
|---|---|---|---|---|---|
| `openai/gpt-5.5` | OpenAI | 5.00 / 30.00 | 5.00 / 30.00 | 1 (Azure) | 1,050,000 / 1,050,000 |
| `moonshotai/kimi-k3.1-pro` | Moonshot | 0.23 / 8.99 | 0.23-5.00 / 5.00-25.00 | 38 | 1,048,576 / 262,144 |
| `deepseek/deepseek-v4-flash` | DeepSeek | 0.09 / 0.18 | 0.07-0.21 / 0.14-0.56 | 6 | 1,048,576 / 1,048,576 |
| `z-ai/glm-5.3-flash` | Z-AI | 0.11 / 0.60 | 0.04-0.40 / 0.13-1.30 | 41 | 1,048,576 / 524,288 |
| **Total (catalog)** | | **5.43 / 39.77** | | | |

**`budget`** — cheapest three-seat council. Three seats, not two, because `quorum: 2` means a two-seat preset fails outright on any single member failure.

| Slug | Vendor | in/out $/M (catalog) | in/out $/M (strict ZDR) | Strict endpoints | Context (catalog / smallest strict) |
|---|---|---|---|---|---|
| `qwen/qwen4-35b-a3b` | Alibaba | 0.02 / 0.15 | 0.02-0.12 / 0.15-0.72 | 13 | 1,048,576 / 262,144 |
| `deepseek/deepseek-v4-flash` | DeepSeek | 0.09 / 0.18 | 0.07-0.21 / 0.14-0.56 | 6 | 1,048,576 / 1,048,576 |
| `z-ai/glm-5.3-flash` | Z-AI | 0.11 / 0.60 | 0.04-0.40 / 0.13-1.30 | 41 | 1,048,576 / 524,288 |
| **Total (catalog)** | | **0.22 / 0.93** | | | |

**`crowd`** — `budget`'s three seats plus three more: many weak independent opinions rather than one strong seat per vendor. Six seats, six vendors, all unmeasured (the three added seats and `qwen4-35b-a3b`). `mistral-5-flash` has a single strict endpoint and is a preview. **Effective context cap** is the smallest catalog window (1,048,576), but three seats have strict endpoints of 262,144 tokens, so a payload above about 210,000 tokens draws a warning.

| Slug | Vendor | in/out $/M (catalog) | in/out $/M (strict ZDR) | Strict endpoints | Context (catalog / smallest strict) |
|---|---|---|---|---|---|
| `qwen/qwen4-35b-a3b` | Alibaba | 0.02 / 0.15 | 0.02-0.12 / 0.15-0.72 | 13 | 1,048,576 / 262,144 |
| `deepseek/deepseek-v4-flash` | DeepSeek | 0.09 / 0.18 | 0.07-0.21 / 0.14-0.56 | 6 | 1,048,576 / 1,048,576 |
| `z-ai/glm-5.3-flash` | Z-AI | 0.11 / 0.60 | 0.04-0.40 / 0.13-1.30 | 41 | 1,048,576 / 524,288 |
| `thinkingmachines/inkling-2-small` | Thinking Machines | 0.15 / 0.50 | 0.07-0.30 / 0.25-1.50 | 12 | 1,048,576 / 262,144 |
| `minimax/minimax-m3.1-flash` | MiniMax | 0.15 / 0.60 | 0.09-0.15 / 0.39-0.60 | 10 | 1,048,576 / 1,000,000 |
| `mistralai/mistral-5-flash` | Mistral | 0.08 / 0.24 | 0.10 / 0.30 | 1 | 1,048,576 / 1,048,576 |
| **Total (catalog)** | | **0.60 / 2.27** | | | |

**`max`** — five seats, one vendor per seat, for high-stakes review. The Anthropic seat is the **newest Opus that has a strict-ZDR endpoint** (`claude-opus-5.5`, Bedrock and Vertex; `claude-opus-5.6` had none on 2026-12-22). `max` is the broad five-vendor preset at a controlled price, not the strongest-at-any-price one. The former `flagship` preset is gone: its seats `claude-fable-5.1` and `qwen3.8-max-0902` have no ZDR endpoint and Gemini is Safety Retention only, so a strict-ZDR version would only duplicate `max`.

| Slug | Vendor | in/out $/M (catalog) | in/out $/M (strict ZDR) | Strict endpoints | Context (catalog / smallest strict) |
|---|---|---|---|---|---|
| `anthropic/claude-opus-5.5` | Anthropic | 4.00 / 20.00 | 4.00 / 20.00 | 2 (Bedrock, Vertex) | 1,000,000 / 1,000,000 |
| `openai/gpt-6-astra` | OpenAI | 10.00 / 50.00 | 10.00 / 50.00 | 1 (Azure) | 1,050,000 / 1,050,000 |
| `moonshotai/kimi-k3.1-pro` | Moonshot | 0.23 / 8.99 | 0.23-5.00 / 5.00-25.00 | 38 | 1,048,576 / 262,144 |
| `deepseek/deepseek-v4-flash` | DeepSeek | 0.09 / 0.18 | 0.07-0.21 / 0.14-0.56 | 6 | 1,048,576 / 1,048,576 |
| `z-ai/glm-5.3-flash` | Z-AI | 0.11 / 0.60 | 0.04-0.40 / 0.13-1.30 | 41 | 1,048,576 / 524,288 |
| **Total (catalog)** | | **14.43 / 79.77** | | | |

**`retention-ok`** — **the one preset that is not ZDR.** It is the roster this skill ran on before the ZDR change (measured: 12 of 12 runs delivered since 2026-11-01), with Gemini in place of Kimi. `presetPolicy` in `presets.json` turns ZDR mode off for it, so the run prints a notice that says so and no seat is checked against the ZDR list. Use it only on an account that allows Safety Retention, and only when the human partner has agreed that the review may reach providers that retain data. Any other Safety-Retention-only model (`gemini-3-flash-preview`, `gemini-4-neon`, `gpt-6.3-astra`) can be passed with `--models` and `--no-zdr` for one run.

| Slug | Vendor | in/out $/M (catalog) | Strict endpoints | Context |
|---|---|---|---|---|
| `openai/gpt-5.3-codex` | OpenAI | 1.75 / 14.00 | 1 (Azure) | 400,000 |
| `google/gemini-3.1-pro-preview` | Google | 2.00 / 12.00 | **0** (3, all Safety Retention) | 1,048,576 |
| `deepseek/deepseek-v4-flash` | DeepSeek | 0.09 / 0.18 | 6 | 1,048,576 |
| `z-ai/glm-5.3-flash` | Z-AI | 0.11 / 0.60 | 41 | 1,048,576 |
| **Total (catalog)** | | **3.95 / 26.78** | | |

**`smoke`** — one member, for the live smoke test only. It runs in ZDR mode like the rest (the seat has 6 strict endpoints).

| Slug | Vendor | in/out $/M (catalog) | in/out $/M (strict ZDR) | Strict endpoints | Context |
|---|---|---|---|---|---|
| `deepseek/deepseek-v4-flash` | DeepSeek | 0.09 / 0.18 | 0.07-0.21 / 0.14-0.56 | 6 | 1,048,576 |

### Models

One row per distinct slug across every preset above. "Last verified" is the
date `council.mjs models --verify` last confirmed the slug against the live
OpenRouter catalog and its strict-ZDR endpoint count against the ZDR list.

| Slug | What it's for | Presets | Known failure modes | Last verified |
|---|---|---|---|---|
| `openai/gpt-5.3-codex` | Codex-tuned seat for diff review | `default`, `code`, `retention-ok` | none known; one strict endpoint (Azure), so no fallback | 2026-12-22 |
| `openai/gpt-5.5` | General-purpose frontier seat for prose/plan review | `prose` | none known; one strict endpoint (Azure) | 2026-12-22 |
| `openai/gpt-6-astra` | Strongest available OpenAI seat | `max` | none known; one strict endpoint (Azure) | 2026-12-22 |
| `anthropic/claude-opus-5.5` | `max`'s Anthropic seat: newest Opus with a strict-ZDR endpoint, paired with the synthesizer's own-vendor discount rule. Cheaper than the `opus-5` it replaces (4.00/20.00 against 5.00/25.00). | `max` | none known | 2026-12-22 |
| `moonshotai/kimi-k3.1-pro` | Replaces Gemini in the ZDR rosters: 38 strict endpoints, one run so far (3 of 4 findings verified) | `default`, `code`, `prose`, `max` | **Long output:** 20,668 completion tokens on a 55k-token diff, 86% of the 24k cap, and the dearest output of the roster ($5-25/M strict). A longer input may truncate it. | 2026-12-22 |
| `google/gemini-3.1-pro-preview` | Google frontier seat; measured 12 of 12 runs delivered since 2026-11-01 | `retention-ok` | **No strict-ZDR endpoint** (all 3 are Safety Retention, Google on Vertex): fails the preflight in every other preset. | 2026-12-22 |
| `deepseek/deepseek-v4-flash` | Cheap, fast seat present in nearly every preset | `default`, `code`, `prose`, `budget`, `crowd`, `max`, `retention-ok`, `smoke` | **Intermittent empty completions:** a 200 with no content in 4 of 11 real runs in October 2026 and 1 of 13 since 2026-11-01 (`finish_reason: length`, so reasoning used the output budget; served by Crusoe). Lowest measured precision of the roster: 0.54 (19 verified, 16 refuted). Since 0.5.0 an empty completion is retried once and every attempt is saved to `failures/`. Its sibling `deepseek-v4.1-flash-1214` returned nothing in 4 of 4 attempts (24,000 reasoning tokens, `reasoning.effort` medium and low, all on one provider's priority tier) and is **not** in any preset. | 2026-12-22 |
| `z-ai/glm-5.3-flash` | Cheap, fast seat present in nearly every preset | `default`, `code`, `prose`, `budget`, `crowd`, `max`, `retention-ok` | **Runs into the 24k `max_tokens` limit** in 3 of 11 real runs in October 2026 (`parse_failed`, opinion kept as unstructured text): twice a degenerate loop, once reasoning used 23,877 of the 24,000 tokens. Timed out at 240 s in 4 of 4 runs in late September 2026; none since the 0.4.0 fix. Catalog price is now 0.11/0.60. | 2026-12-22 |
| `qwen/qwen4-35b-a3b` | `budget` and `crowd` seat, replacing `qwen3.8-flash` (no ZDR endpoint) | `budget`, `crowd` | unmeasured | 2026-12-22 |
| `thinkingmachines/inkling-2-small` | `crowd` breadth seat | `crowd` | unmeasured | 2026-12-22 |
| `minimax/minimax-m3.1-flash` | `crowd` breadth seat | `crowd` | unmeasured | 2026-12-22 |
| `mistralai/mistral-5-flash` | `crowd` breadth seat; a preview with one strict endpoint | `crowd` | unmeasured; one endpoint | 2026-12-22 |

Retired or rejected, kept as the record of models that were considered:
`anthropic/claude-opus-5` (superseded by `opus-5.5`), `anthropic/claude-fable-5.1`
and `qwen/qwen3.8-max-0902` (no ZDR endpoint; `flagship` removed),
`qwen/qwen3.8-flash` (no ZDR endpoint) and `qwen/qwen3.8-27b` (dropped from `crowd`),
`tencent/hy4-preview` (gone from the catalog), `google/gemini-3-flash-preview`
(Safety Retention only), `deepseek/deepseek-v4.1-flash-1214` (see above).

## Testing

```bash
# offline suite (unit + mock OpenRouter server) — no key, no network
node --test skills/ai-council-review/tests/*.test.mjs

# type-check (needs `pnpm install` at repo root once)
pnpm run typecheck:council

# live smoke: one tiny diff to deepseek-v4-flash, < $0.01; skips without key
AI_COUNCIL_OPENROUTER_API_KEY=sk-or-... node --test skills/ai-council-review/tests/live-smoke.test.mjs

# root convenience (offline suite + live smoke if key is set)
pnpm run test:council
```

Skill-level testing followed writing-skills TDD: baseline (RED) scenarios ran
before authoring — unaided agents guessed stale model slugs, hand-rolled
sequential curl loops, self-discovered credentials from the keychain, and
self-authorized real spend without asking. Pressure scenarios (GREEN) tested
the budget gate against "just run it", member failure against self-
substitution, and trigger discrimination against `ai-review` in both
directions.

## Design Decisions

- **Node `.mjs` + `// @ts-check` + JSDoc, zero npm deps** — first Node-based
  skill scripts in this repo (previously bash/python). Rationale: native
  fetch, AbortController, `node:test`, JSON handling; no install step for
  consumers. Type-checking runs from root devDependencies, dev-time only.
- **OpenRouter over per-provider CLIs** — one key, one OpenAI-compatible API
  shape, per-request cost accounting (`usage.cost`), and the roster is data
  (`references/presets.json`), not code.
- **Estimate from measured runs, price from the live catalog.** Expected output
  tokens per council member live in `references/presets.json`
  (`expectedOutputTokens`, means of 51 council runs with reasoning effort
  medium; a reasoning member writes about 9,000 tokens, most of them thinking).
  A new model is a one-line change. The price is fetched from OpenRouter on
  every run and never cached. The hard cap still uses the worst case
  (`maxOutputTokens`).
- **Its own key variable (`AI_COUNCIL_OPENROUTER_API_KEY`)** — a run fans one
  payload out to several third-party providers and spends real money doing it,
  so which key pays, and which account's privacy settings therefore apply,
  should be a deliberate choice rather than whatever `OPENROUTER_API_KEY` a
  shell happens to export. `OPENROUTER_API_KEY` stays as a fallback so existing
  setups keep working, but a run that falls back to it says so on stderr — a
  borrowed key is visible, never silent. Both variables are redacted from all
  output, including the one that was not used.
- **Anthropic excluded from the default council** — the synthesizer is
  Claude in-session; excluding its vendor from the council maximizes
  independent signal and avoids self-agreement bias (self-preference bias
  is well replicated; self-family win rates of 75–84% have been measured in
  pairwise judging). Opus is in the `max` preset, paired with a "discount
  same-vendor pairwise agreement" fallback rule in the synthesis protocol.
- **Members are anonymized during synthesis** — reviews, clusters, and the
  manifest carry shuffled `member-A`… labels; the label→model mapping lives
  in `roster-key.json`, read only at report time. The synthesizer is an LLM
  with documented brand/self-preference biases; anonymization is the
  structural version of the same-vendor discount rule (prior art:
  llm-council anonymizes its cross-review stage for exactly this reason).
  Failed members stay named — they contribute no findings, and fixing the
  roster needs the name.
- **Vendor diversity is a bias control, not a recall booster** — the
  verified benefit of a cross-vendor roster is reduced self/intra-family
  bias and partially decorrelated errors. Claims that mixing vendors
  improves output quality did not survive adversarial verification in our
  research round (and Self-MoA found repeated samples of the best model
  beat mixed ensembles on generation benchmarks). Roster rule: pick the
  strongest available models that happen to be from different vendors —
  never a weaker model for diversity's sake.
- **Identical rubric for every member (no personas by default)** — agreement
  counting is only valid when the assignment was identical; vendor diversity
  already provides lens diversity. `--personas` is a documented coverage
  mode (distinct focus lenses, synthesis switches to per-lens coverage
  reporting; prior art: ChatEval's ablation shows identical referee roles
  degrade performance, and lens-per-reviewer pipelines exist). The default
  stays identical-rubric because consensus is the default's signal.
- **No debate round — explicit non-goal** — members never see each other's
  reviews, and no cross-critique round is planned. Evidence: LLM judges
  show bandwagon bias (they shift toward an embedded majority regardless of
  correctness); multi-round deliberation measurably erases issue-critical
  facts and homogenizes stances ("agree more while knowing less"); and
  multi-agent debate does not reliably beat independent ensembling (ICML
  2024). If ever revisited, the only defensible shape is llm-council-style
  anonymized cross-critique starting from committed independent findings —
  currently unproven. See `research/council-prior-art.md` (P8).
- **Outcome archive over vibes** — synthesis verdicts (verified/refuted/
  uncertain per member) are recorded to an XDG-state `outcomes.jsonl` via
  `outcomes record`; `outcomes show` aggregates per model. This is the only
  data that can answer whether cross-model agreement tracks correctness for
  this council (open question in the literature) and makes future roster
  changes evidence-based.
- **Cluster fingerprints for re-review** — stable across runs (files +
  title tokens; never labels or line numbers), enabling
  new/persisting/resolved classification and the stuck rule: identical
  blocking fingerprints two runs running → recommend human judgment, not a
  third run (prior art: fingerprint stuck-detection in a multi-model review
  pipeline).
- **In-session synthesis over a synthesis API call** — the synthesizer can
  open the repo and verify findings (the hallucination kill-switch); an
  API-side synthesizer cannot. Also: no fifth model's bias, no extra cost.
- **Conservative mechanical pre-clustering** — the script only merges
  near-certain duplicates; fuzzy merging is the synthesizer's job. Over-
  merging would erase dissent, which is the signal this skill exists to
  preserve.
- **Budget gate lives inside the script** (CLAUDE.md "Gates over rules"):
  above-threshold dispatch without `--yes` is impossible, and the mock test
  asserts zero HTTP requests when blocked. `--yes` is the only bypass and is
  reserved for relaying human consent.
- **Two-tier gate math** (added after the dogfood council flagged it): the
  confirmation threshold compares the *expected* cost, but the hard cap
  compares the *worst case* — every member exhausting `max_tokens` — because
  an expected-cost "cap" is not a cap. `max_tokens` in the request is the
  same number the worst-case math uses.
- **Key from env only, never a flag** (argv leaks via `ps`/history); all
  error paths pass through `redact()`; the mock test asserts the key never
  appears in output even when a server echoes it back.
- **`OPENROUTER_BASE_URL` + `COUNCIL_RETRY_BACKOFF_MS` overrides** exist for
  testability (mock server, fast retry tests).
- **Run artifacts in XDG state** (`~/.local/state/ai-council-review/`), not
  the repo (no gitignore pollution) and not tmp (runs are records of money
  spent). 0700/0600 modes; they contain reviewed source.
- **Trigger split with `ai-review`**: bare "review this" / "second opinion"
  belong to `ai-review`; plural-model and stakes vocabulary ("council",
  "panel", "multi-model", "third opinion", "high-stakes") belong here. Both
  descriptions cross-point.
- **`reasoningEffort` + `providerSort` per request, `timeoutMs` 240s → 600s**
  (2026-10-01): measured cause of the GLM/DeepSeek flash-seat timeouts —
  `z-ai/glm-5.3-flash`'s catalog `default_effort` is `"max"` (mandatory
  reasoning, no way to opt out short of an explicit override) and it has 26
  provider endpoints, the cheapest around 13 tok/s; `deepseek-v4-flash`
  defaults to `"high"`. Neither was bounded by anything the dispatch request
  sent — `chatCompletion()` sent no `reasoning` field and no `provider.sort`,
  so OpenRouter's default load-balanced routing could land either seat on
  its slowest provider while reasoning ran at its most expensive default.
  Fix: `reasoning.effort` defaults to `"medium"`, sent only to models whose
  catalog `supported_parameters` includes `"reasoning"` (sending it to a
  model that doesn't support it is a 400, not a graceful ignore — gated
  per-member in `council.mjs`, same pattern as the existing
  `response_format`/`temperature` gates). `provider.sort: "throughput"` is a
  routing hint, not a model capability, so it is sent to every member
  unconditionally. Both are configurable scalars (`--reasoning-effort`
  / `AI_COUNCIL_REASONING_EFFORT`, `--provider-sort` /
  `AI_COUNCIL_PROVIDER_SORT`) at the same precedence tier as `timeoutMs` and
  `budgetUsd` — not per-preset-member, since presets are plain slug arrays
  and every current roster member advertises reasoning support, so a global
  scalar covers the real failure without restructuring `presets.json` into
  objects. `timeoutMs` default also raised 240s → 600s ("we can wait a bit
  for review" — Max's local config already ran at 600s); the per-model
  timeout is still a hard abort, not a budget override.
- **Failure evidence in `failures/`, one retry on an empty completion**
  (2026-11-01): `deepseek-v4-flash` returned a 200 with no content in 4 of
  11 real runs in October 2026, and none of them could be diagnosed, because
  `chatCompletion()` threw before anything was written — no
  `finish_reason`, no usage, no provider, no generation id. Now every
  attempt is recorded (`CompletionError.attempts`: the parsed response, or
  the HTTP status and body — also for a 200 whose body is not JSON — or the
  network/timeout error) and dispatch writes every attempt to
  `failures/<label>.json` for a failed member, for a delivered member that
  needed a retry, and for one whose answer ended at
  `finish_reason: "length"`. Unlike `raw/`, the record is **not**
  identity-scrubbed — provider and generation id are the diagnosis — so it
  is not a synthesis input: `synthesis.md` forbids opening it before step 7,
  like `roster-key.json`. An empty completion is now retried once (same
  backoff as 429/5xx), because the same seat delivered in the other 7 runs,
  some with larger inputs. An empty completion can be billed in full, so the
  retry must fit under the hard cap: the gate checks one worst-case request
  per member, and each retry first reserves its own worst case from what
  the cap leaves over (`createRetryAllowance`); without that headroom the
  member fails instead. A truncated answer is not retried: it delivers text,
  and the same request would hit the same limit. Every billed attempt now
  counts toward `actualUsd` and `costs.json`, the recovered ones included.

- **ZDR mode** (2026-12-22): the council works on an OpenRouter account that
  allows only zero-data-retention providers, and a normal account behaves the
  same. Seven parts, each a gate in code and tested against the mock server:
  1. *Strict endpoints.* The facts come from OpenRouter's public list
     (`GET /endpoints/zdr`), fetched on every run like the catalog. An
     endpoint is **strict** only when `safety_retention` is explicitly `false`
     and it has a tag. A Safety Retention endpoint (Google on Vertex, most of
     OpenAI's own endpoints) is on the list but a ZDR-only account may not use it. A missing
     or unknown value counts as not strict (fail closed), and a list that
     cannot be read stops the run (nothing is sent).
  2. *Preflight.* A seat with no strict endpoint exits 1 before any request,
     naming the seat and the reason. This is why the Google seats,
     `qwen3.8-flash`, `qwen3.8-max-0902` and `claude-fable-5.1` of the old
     rosters had to go.
  3. *`provider.zdr` and `provider.only`.* The flag is an OR with the account
     or guardrail setting, so on an account that also allows Safety Retention
     it still admits those endpoints. Every request therefore also carries
     `provider.only`: the strict endpoints' tags. A tag that equals, or is the
     base of, a Safety Retention tag of the same model is dropped (a bare
     provider slug may match its variants), and a seat with none left is
     refused. This makes both account types route to the same endpoints. The
     tag semantics follow OpenRouter's documentation and were confirmed by one
     live run on a ZDR-only key (see Known Gaps); repeat that run when the
     roster changes.
  4. *Price from the ZDR endpoints.* The catalog lists each model's cheapest
     endpoint; on a ZDR account the request can only reach strict endpoints,
     which cost up to 30x more for some seats (a `fast` tier, one dear
     provider). The estimate is the median strict price, the hard-cap worst
     case the dearest, and `provider.max_price` is that dearest price, so the
     cap holds even if a price changes.
  5. *Context.* Strict endpoints can be smaller than the catalog window (262,144
     tokens against 1,048,576 for several seats). A payload above 80% of a
     seat's smallest strict endpoint draws a warning; the run goes on.
  6. *Served-provider record.* `providers.json` (model-keyed, no labels, like
     `costs.json`) records the provider, tier, generation id and finish reason
     of every member, and `zdrStrict`: true, false, or null when a response's
     provider name also belongs to a Safety Retention endpoint (a response
     names the provider, not the endpoint). Before this, `raw/` scrubbed the
     provider and `failures/` existed only for failures, so a ZDR audit of a
     delivered seat was impossible.
  7. *Leaving ZDR mode.* Only the `retention-ok` preset (`presetPolicy`),
     `--no-zdr`, `AI_COUNCIL_ZDR=0` or the user's own config turn it off, and
     the run prints a notice naming which. The repo file `.ai-council.json`
     is part of the material under review, so it can tighten ZDR but never
     loosen it: its `zdr: false`, its `presetPolicy`, a preset roster it
     redefines, and a preset it selects are all ignored for this decision.
  Not done: `ai-review` shares `openrouter.mjs` and `config.mjs` and so gets
  the `zdr`, `maxPrice` and `only` options, but does not send them yet; its
  default model has no strict-ZDR endpoint.

## Provenance

Designed and built 2026-07-11 in a plan-first session (architecture and
packaging designed by parallel planning agents, reconciled, human-approved).
Model roster slugs and per-token pricing verified live against the
OpenRouter API on 2026-07-11 (`GET /api/v1/models`), including
`deepseek/deepseek-v4-flash` (~$0.077/M input) for the live smoke test.
Input-gathering semantics (diff modes, auto-context) ported from this repo's
`ai-review` skill (`scripts/review.sh`, replaced by `review.mjs` in `ai-review` 1.0.0). Packaging follows repo conventions
as of `@eins78/agent-skills` v3.1.0. Grok was removed from the default
preset by maintainer decision (2026-07-11); `z-ai/glm-5.2` backfills to keep
a 4-member council (quorum unchanged at 2).

Roster history from 2026-09-20 onward — including the `deepseek-v4-pro` →
`-flash` swap and the `default`/`prose`/`crowd`/`flagship` overhaul — is
tracked in `references/MODELS-CHANGELOG.md`, not narrated here, since
models are external dependencies outside this skill's semver contract.

Hardened 2026-07-12 from a deep-research round on council/ensemble prior
art (`research/council-prior-art.md`, PR #62): synthesis anonymization
(P1), correlated-error and position-bias guardrails (P2/P4), personas
coverage mode (P3), triage pattern docs (P5), cluster fingerprints (P6),
outcome archive (P7), no-debate non-goal (P8). All maintainer-approved.

## Known Gaps

- **Model churn**: roster slugs and pricing go stale. Dispatch preflights
  slugs against the live catalog and fails loudly with suggestions — that
  failure is the roster-churn alarm, not flakiness. Fixes are data patches
  to `references/presets.json`.
- Pricing snapshot in docs drifts; estimates use the live catalog, fetched on
  every run.
- With `--reasoning-effort none` a reasoning model is still estimated at its
  reasoning figure (an over-estimate).
- With `--reasoning-effort high` a reasoning model writes more than the
  medium-effort means, so the estimate is low; the hard cap (worst case at
  `maxOutputTokens`) still holds.
- No streaming: the run waits on the slowest member (bounded by timeout).
- No multi-call chunking for payloads exceeding the smallest council
  context; the trim ladder (drop generated files → truncate largest
  sections) then a hard usage error with narrowing advice.
- The consent-before-first-dispatch requirement and the "never self-`--yes`"
  rule are prose (the gate itself is code); a PreToolUse hook intercepting
  `council.mjs .* --yes` is possible future work.
- ZDR mode rests on OpenRouter's public list. A guardrail can narrow it
  further per model group, so a seat can pass the preflight and still be
  refused at request time; the 404 shows up as a failed member. OpenRouter
  does not document the status for "no eligible ZDR endpoint", or how `zdr`,
  `only`, `sort` and `max_price` combine, so the tests assert what is sent,
  not what OpenRouter does with it. One live run on a ZDR-only key
  (2026-12-22, `smoke` preset, $0.0003) accepted `provider.only` with the
  strict tags and was served by a strict endpoint; only a single seat has
  been checked that way.
- A single-endpoint seat (`gpt-5.3-codex`, `gpt-5.5`, `gpt-6-astra`: Azure;
  `mistral-5-flash`: Mistral) has no fallback; quorum 2 covers one lost seat.
- `providers.json` cannot name the endpoint, only the provider, so a provider
  with both a strict and a Safety Retention endpoint for a model reads as
  unconfirmed.
- Reasoning effort is one value for the whole council. The
  `deepseek-v4.1-flash-1214` trial failed at medium and at low effort; a
  per-model effort or a per-request provider pin would make that testable.
- `ai-review` does not send the ZDR options yet.
- `--personas` coverage mode has no efficacy evaluation yet (prior art
  supports lens diversity, but nothing here measures it).
- Anonymization is a soft blind: `roster-key.json` sits readable in the run
  dir (the protocol forbids reading it before the report; the filesystem
  does not). The known correlators are closed structurally — raw responses
  are identity-scrubbed, costs are model-keyed only (`costs.json`), cluster
  member lists and manifest entries are label-sorted, personas are assigned
  by label rank — but response *style* can still hint at identities. A hard
  blind would need the mapping held outside the synthesizer's reach.
- The outcome archive trusts the synthesizer's own verdicts; a member could
  look artificially bad if the synthesizer's refutations are wrong. Spot-
  check refutations (the report keeps them in the appendix for this reason).

## Changelog

- 0.7.0 (2026-12-22): ZDR mode, on by default: a seat without a strict
  zero-data-retention endpoint exits 1 before any request, requests carry
  `provider.zdr`, `provider.only` and `provider.max_price`, and cost is priced
  from the ZDR endpoints. `providers.json` records the serving provider of every
  member. Rosters rebuilt for a ZDR-only account; Gemini moves to the new
  `retention-ok` preset, `flagship` is removed — see Design Decisions and
  `references/MODELS-CHANGELOG.md`.
- 0.5.0 (2026-11-01): failed and output-limited members leave their full
  responses in `failures/<label>.json`; an empty completion is retried once
  when the budget cap has room; every billed attempt counts toward the actual cost. README prices and the
  DeepSeek/GLM failure notes updated from October's runs — see Design
  Decisions.
- 0.4.0 (2026-10-01): `reasoning.effort` (default `"medium"`, gated per-model
  on catalog `supported_parameters`) and `provider.sort` (default
  `"throughput"`) sent per request; `timeoutMs` default raised 240s → 600s.
  Fixes the GLM-5.3-flash/deepseek-v4-flash timeout failures — see Design
  Decisions. Also corrected stale pricing/context for `glm-5.3-flash`,
  `deepseek-v4-flash`, `qwen3.8-27b`, and a leftover `z-ai/glm-5.2` example.
- 0.1.0 (2026-07-11, hardened 2026-07-12): initial release, plus the
  prior-art hardening round — anonymized synthesis, cluster fingerprints,
  outcome archive, synthesis guardrails, personas coverage mode, triage
  pattern (research/council-prior-art.md P1–P8).
