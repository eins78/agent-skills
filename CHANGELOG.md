# @eins78/agent-skills

## 5.4.0

### Minor Changes

- [#132](https://github.com/eins78/agent-skills/pull/132) [`27cb73b`](https://github.com/eins78/agent-skills/commit/27cb73b46159412d6dcdcf8380403fe799eaaa90) Thanks [@eins78-agents](https://github.com/apps/eins78-agents)! - **`ai-council-review`** — runs on an OpenRouter account that allows only zero-data-retention providers, and the default council changes to fit.

  ZDR mode is on by default: a seat with no strict ZDR endpoint is refused before any request, requests are limited to those endpoints, and cost is priced from them. Gemini and the seats without a ZDR endpoint leave the presets; the new `retention-ok` preset (or `--no-zdr`) keeps Gemini for accounts that allow data retention, and `flagship` is removed. Each run now records which provider served every member.

### Patch Changes

- [#132](https://github.com/eins78/agent-skills/pull/132) [`27cb73b`](https://github.com/eins78/agent-skills/commit/27cb73b46159412d6dcdcf8380403fe799eaaa90) Thanks [@eins78-agents](https://github.com/apps/eins78-agents)! - **`ai-review`** — picks up the council's updated OpenRouter library; behaviour is unchanged.

  The shared library gained optional ZDR request fields and a stricter config resolver. `ai-review` does not send the new fields yet.

## 5.3.0

### Minor Changes

- [#129](https://github.com/eins78/agent-skills/pull/129) [`8ed57b1`](https://github.com/eins78/agent-skills/commit/8ed57b1c64f6e87c5bb9f3560aebd97657616168) Thanks [@eins78-agents](https://github.com/apps/eins78-agents)! - **`pandoc`** — `md2pdf-print.sh --phone` makes an A5 PDF with large type for reading on a phone.

  The A4 print PDF at 9 pt is too small on a phone screen. `--phone` adds an A5 stylesheet over the print theme. The script now also passes `--columns=10000` to pandoc, so pipe tables no longer get fixed column widths; the default A4 output changes only for tables with a source line over 72 characters, whose number columns no longer take as much width as the text column.

### Patch Changes

- [#129](https://github.com/eins78/agent-skills/pull/129) [`bacec05`](https://github.com/eins78/agent-skills/commit/bacec05fea57e886f29c7023873fd6ce9ad902b9) Thanks [@eins78-agents](https://github.com/apps/eins78-agents)! - **`dossier`** — the review commit gate now counts findings the lens reviewers write, not only `### F<n> —`.

  Reviewers that headed findings `N1` or `S3` slipped past the gate, so a dossier could be committed with undispositioned findings. The lens prompts now name a heading form per lens (`H`, `S`, `I`), and the gate counts any `### <ID> —` heading plus `**Finding:**` lines against the dispositions.

## 5.2.0

### Minor Changes

- [#126](https://github.com/eins78/agent-skills/pull/126) [`8a9fe04`](https://github.com/eins78/agent-skills/commit/8a9fe0460e3d284f4f41ebd9a4fc56803da161ff) Thanks [@eins78-agents](https://github.com/apps/eins78-agents)! - **`technical-explainer`** — each of the reader's questions now gets its own sheet on the page; the sheets are listed in a new `sheets.tsv`.

  A sheet is a schematic with its own steps, the same parts grouped by another column, or a timeline of dated changes. Each of these has a lead paragraph, and a step card beside the drawing describes each step in words; the notes sheet comes last. Adding another sheet of these kinds needs no change to `build.mjs`, and a page made without `sheets.tsv` builds as before.

## 5.1.0

### Minor Changes

- [#122](https://github.com/eins78/agent-skills/pull/122) [`e5ee99f`](https://github.com/eins78/agent-skills/commit/e5ee99f17138de4dd30b7f36c01d3fe2ae73aa04) Thanks [@eins78-agents](https://github.com/apps/eins78-agents)! - **`technical-explainer`** — new skill (beta) for pages that show and explain one system, existing or proposed.

  It ships a method, a starter page in the schematic drawing-set look, and a build script that refuses a fact without a source and a page that holds a term its owner wants kept out. The page is one self-contained HTML file; publishing it as a Claude Artifact is optional.

### Patch Changes

- [#123](https://github.com/eins78/agent-skills/pull/123) [`26535e0`](https://github.com/eins78/agent-skills/commit/26535e0766f8151512e7fc377f6294663b21fc1c) Thanks [@eins78-agents](https://github.com/apps/eins78-agents)! - **`dossier`** — `archive-source.sh` records a refused fetch as `refused (HTTP 403)` instead of `capped`, and the source-index gate accepts an empty index.

  A proxy that refuses the https tunnel, or an origin that answers 403, used to be logged as a size cap (and an origin error page could be stored as the capture). Genuinely over-cap sources are now correctly `capped` rather than `unavailable`. The `sources-index-consistency.sh` hook no longer exits 1 with no message on an `index.md` that has no rows.

- [#120](https://github.com/eins78/agent-skills/pull/120) [`9b8e449`](https://github.com/eins78/agent-skills/commit/9b8e449ab1f5bc644f8bceb53c7a1a7ae8d5dd36) Thanks [@eins78-agents](https://github.com/apps/eins78-agents)! - **`ballot`** — the artifact-mode steps add a parse check of the page's script before publishing.

  One syntax error in the page's script, such as an unescaped `"` inside a question's text, stops the whole script and leaves the page without a title or cards. The checklist now compiles the script with a one-line Node command first, and the template's comment above `DECS` says how to quote.

## 5.0.0

### Major Changes

- [#119](https://github.com/eins78/agent-skills/pull/119) [`d10cf4e`](https://github.com/eins78/agent-skills/commit/d10cf4efaa80467300e430af7d77395190c86a09) Thanks [@eins78-agents](https://github.com/apps/eins78-agents)! - **`ai-review`** — now reviews through OpenRouter with a streamed answer, and the Gemini and Codex CLIs are gone.

  `ai-review` 1.0.0 uses the same API and key as `ai-council-review` (`AI_COUNCIL_OPENROUTER_API_KEY`, else `OPENROUTER_API_KEY`), prints the review as it is written, checks the key before any work (exit 4), estimates the cost from the live OpenRouter price and measured output lengths per model, prices a reasoning model's worst case at twice `max_tokens`, and shares the exit codes 0–4. `REVIEW_PROVIDER` and `GEMINI_API_KEY` no longer do anything; `review.sh` is replaced by `review.mjs`. `ai-council-review` gets a streaming client function, a changed exit-2 hint, and its auto-context no longer reads a `CLAUDE.md`, `PLAN.md` or plan file that is a symbolic link leading outside the repository or to a hidden file such as `.env`, and its cost estimate now uses the live price on every run and measured output lengths per model (setting `expectedOutputTokens`); its rosters are unchanged.

## 4.9.1

### Patch Changes

- [#117](https://github.com/eins78/agent-skills/pull/117) [`2fd46ad`](https://github.com/eins78/agent-skills/commit/2fd46ad28067101f1b3883bbcefd91e4383bb772) - **`ballot`** — the artifact ballot's Send button no longer blocks while a Must question is open.

  A voter can always send: an open Must question shows a warning next to the button, each card gets a "Clear choice" button, and the record lists the questions sent without a choice in `unanswered`. `CONFIG.gateTiers` is renamed `warnTiers`.

## 4.9.0

### Minor Changes

- [#115](https://github.com/eins78/agent-skills/pull/115) [`9331c3f`](https://github.com/eins78/agent-skills/commit/9331c3f84cf9c102416c365b9bcd76395a5fc01d) - **`ai-council-review`** — failed members now leave their full responses in the run directory, and an empty answer is retried once.

  When a member fails (empty answer, HTTP error, malformed body, timeout), needs a retry, or hits the output limit, every attempt is saved to `failures/<member>.json` with provider, generation id, `finish_reason` and usage, so a flaky model can be diagnosed after the run. An empty completion gets one retry when the budget cap has room for a second full request, and every billed attempt counts toward the actual cost. README prices and the DeepSeek/GLM failure notes are updated.

## 4.8.0

### Minor Changes

- [#112](https://github.com/eins78/agent-skills/pull/112) [`54856a1`](https://github.com/eins78/agent-skills/commit/54856a153899708f3dbf6ec4cd0f96555fc7f1c4) - **`ballot`** — adds an optional, Claude-specific artifact mode: the decider picks options on a published page instead of editing markdown.

  It needs Claude Code's `Artifact` tool (or claude.ai) with the `db` capability; the markdown ballot stays the default and works with any agent. The skill gains a short pointer section, a reference with the agent's steps and limits, and a data-driven `ballot-artifact.html` template.

- [#47](https://github.com/eins78/agent-skills/pull/47) [`2f6c60d`](https://github.com/eins78/agent-skills/commit/2f6c60d66943c5a201bb048070289e6329f7aa59) - **`agent-workspace`** — new alpha skill for shared git repos where humans and agents work together.

  It gives agents a protocol for landing in such a repo (orient, locate, contribute), a data-scope boundary that keeps content from crossing between workspaces, and a guide for bootstrapping or migrating one. Where real workspaces disagree — stories or projects, root or `docs/`, who commits — it lists the options instead of picking one. Alpha and a living document: expect it to change.

## 4.7.1

### Patch Changes

- [#110](https://github.com/eins78/agent-skills/pull/110) [`1453663`](https://github.com/eins78/agent-skills/commit/1453663c4346d6aed228f950052edbe111e2fe3b) - **`dossier`** — the commit gate no longer denies pure renames of an existing dossier.

  Moving a folder with `git mv` staged its `DOSSIER-*.md` as a new path, so the commit was blocked although the content was unchanged. Renames detected as `R100` now pass, like merges; a rename that also edits the dossier is still gated. Fixes [#109](https://github.com/eins78/agent-skills/issues/109).

## 4.7.0

### Minor Changes

- [#108](https://github.com/eins78/agent-skills/pull/108) [`9e3df4c`](https://github.com/eins78/agent-skills/commit/9e3df4c123c61b97aed03254d32af1c6ab4dcec1) - **`ai-council-review`** — GLM/DeepSeek flash-seat timeouts fixed: reasoning effort and throughput provider sort are now sent per request, and the default per-model timeout rose from 240s to 600s.

  `z-ai/glm-5.3-flash` and `deepseek/deepseek-v4-flash` were timing out in council
  runs because neither request bounded reasoning effort or provider routing —
  both now default to `reasoning.effort: "medium"` (sent only to models whose
  catalog entry supports it) and `provider.sort: "throughput"`, both
  configurable. Also corrects stale pricing/context for `glm-5.3-flash`,
  `deepseek-v4-flash`, and `qwen3.8-27b` in the README, and a leftover
  `z-ai/glm-5.2` usage example.

- [#106](https://github.com/eins78/agent-skills/pull/106) [`8dffffc`](https://github.com/eins78/agent-skills/commit/8dffffc904b4ede1f52de6cde7d2e9dba807758f) - **`chrome-browser`** — the launcher now uses Chrome stable when Chrome for Testing is a major version behind it.

  CfT is still preferred for its distinct Dock icon, but a CfT build left behind
  stable presents a browser fingerprint that bot-detection vendors reject, so sign-in
  pages refuse to proceed while the same login works in Safari. Override with
  `CHROME_CDP_PREFER=testing` or `CHROME_CDP_PREFER=stable`.

### Patch Changes

- [#105](https://github.com/eins78/agent-skills/pull/105) [`2a1846f`](https://github.com/eins78/agent-skills/commit/2a1846fedbf0f1efcbea55f6ec695bfc5419571f) - **`ai-council-review`** — the `max` preset's Anthropic seat moves from `claude-opus-4.8` to `claude-opus-5`.

  `max` takes the newest Opus, not the strongest Anthropic model — the strongest is
  `claude-fable-5.1`, and that is `flagship`'s seat. Successive Opus releases share
  the same $5/$25 tier, so the preset's cost is unchanged.

## 4.6.0

### Minor Changes

- [#103](https://github.com/eins78/agent-skills/pull/103) [`dcdf9df`](https://github.com/eins78/agent-skills/commit/dcdf9dfb2077015eacc6b4130feda44319188ef2) - **`ai-council-review`** — `default` is now the code-review roster; this is a **behaviour change** for every adopter, not a patch.

  The old `default` roster (`gpt-5.5`) survives as the new `prose` preset. `budget` drops `x-ai/grok-4.3` for a three-vendor, three-seat roster (`qwen/qwen3.8-flash`); `max` upgrades its OpenAI seat to `gpt-6-astra`; two new presets, `crowd` (six cheap seats) and `flagship` (four extravagant seats), round out the set. All slugs verified live against the OpenRouter catalog. README.md now carries per-preset and per-model tables, and roster history moves to a new hand-maintained `references/MODELS-CHANGELOG.md` — models are external dependencies outside this skill's semver contract.

## 4.5.1

### Patch Changes

- [#100](https://github.com/eins78/agent-skills/pull/100) [`40fd04e`](https://github.com/eins78/agent-skills/commit/40fd04e0c1148a6c3d843dd575c156b0052d1ab9) - **`dossier`** — `dossier-commit-gate.sh` no longer denies merge commits that only integrate an already-committed dossier.

  During a merge the index holds the whole incoming tree, so a dossier committed upstream looked like one being authored and every session that merged `origin/main` before pushing was blocked. The gate now checks only what the merge itself contributes (files differing from every parent), so a dossier added by hand during a merge is still denied. Both directions are covered by `tests/test-commit-gate.sh`.

- [#101](https://github.com/eins78/agent-skills/pull/101) [`bd23480`](https://github.com/eins78/agent-skills/commit/bd234802073624df6734a745657867c7728213ec) - **`ai-council-review`** — the `default`, `code`, `budget` and `max` presets now seat `deepseek/deepseek-v4-flash` and `z-ai/glm-5.3-flash` instead of `deepseek/deepseek-v4-pro` and `z-ai/glm-5.2`.

  The pro model timed out and glm-5.2 returned an empty completion on a 30k-token code diff, degrading the council to 2 of 4. The flash slugs are verified live and cheaper; estimates drop accordingly. Override any preset in `~/.config/ai-council-review/config.json` if you want the previous roster.

- [#99](https://github.com/eins78/agent-skills/pull/99) [`05e7cd1`](https://github.com/eins78/agent-skills/commit/05e7cd1564cd5ef71c4de24b49e616504a419570) - **`paprika-recipes`** — covers the case where a recipe exists only as narration in a video, plus recovery when `import --confirm` hangs.

  Adds *When the recipe is only spoken*: a reel or short often has no recipe text anywhere, and the recipe is in the audio. The section stays on the recipe-management side of the line — it names no tools or flags, because fetching and transcribing a video is ordinary media work that differs per machine. What it does give is the judgement that makes a heard recipe trustworthy: read the caption first (the recipe is often just there), treat on-screen text as auto-subtitles rather than an ingredient card until checked, cross-check every amount against scales and packs visible in frame, write your own directions instead of pasting a transcript, expect subtitles burned into any photo you pull, and record in `notes` that the amounts were heard.

  Also adds *When `--confirm` appears to hang*: don't pipe the import through `tail` (it prints only at EOF, hiding the progress lines), check for an already-open sheet before re-running `open` (a second call stacks another sheet), and verify every PID before killing, since `pgrep -f paprika-recipe.mjs` also matches the shell that ran it. The hang was not reproduced and no cause is claimed; it is recorded as an open question in the skill README.

## 4.5.0

### Minor Changes

- [#97](https://github.com/eins78/agent-skills/pull/97) [`8f4c61e`](https://github.com/eins78/agent-skills/commit/8f4c61eeb1c274c17ec41f0305d6dcad7b8a0d81) - **`ai-council-review`** — the council reads its own `AI_COUNCIL_OPENROUTER_API_KEY`.

  A council run fans one payload out to several third-party providers and spends
  real money doing it, so it should not silently inherit whatever
  `OPENROUTER_API_KEY` a shell happens to export. Point the council's own
  variable at a dedicated, budget-capped key; the generic name still works as a
  fallback, and a run that falls back to it says so.

## 4.4.0

### Minor Changes

- [#92](https://github.com/eins78/agent-skills/pull/92) [`57afa23`](https://github.com/eins78/agent-skills/commit/57afa234fbd7f6e5e7d0c44bb263e2bb8183bd08) - **`apple-mail`** — recipes now iterate accounts instead of querying unqualified `inbox`.

  `messages of inbox` is unified in membership but grouped by account in order, not
  date-sorted, so a positional read like `message 1 of inbox` silently returns one
  account's mail and a `whose` clause over it can exceed AppleScript's event timeout.
  Every recipe now queries a named account's mailbox, backed by a new
  `mail-across-accounts.sh` helper for the common cross-account jobs.

  Unread counts also switch from `count (messages … whose read status is false)` to
  the `unread count` property. The `whose` form walks every message: measured on a
  five-account store it returned nothing in 90s and left Mail.app wedged, while the
  property answered in 0.11s with an identical result. One carve-out follows from
  this — `unread count of inbox` is safe to call unqualified, because the ordering
  problem above only affects reads that enumerate.

### Patch Changes

- [#87](https://github.com/eins78/agent-skills/pull/87) [`a50b460`](https://github.com/eins78/agent-skills/commit/a50b460641d5f01b7f111335b3bad9136f47dfc4) - **`apple-mail`** — the description now covers on-disk archive search, not just AppleScript.

  The skill has documented two access paths since 1.1.0, but its description named only Mail.app and AppleScript, so it under-triggered on requests to find old mail in a large or multi-account archive. It now names both paths and the attachment commands, and states that the on-disk path works with Mail.app closed.

- [#94](https://github.com/eins78/agent-skills/pull/94) [`9d77979`](https://github.com/eins78/agent-skills/commit/9d77979f95c0b3aed807425b5005b688e072b1b7) - **`chrome-browser`** — browser automation no longer breaks when the display sleeps.

  Chrome is now launched with `--disable-backgrounding-occluded-windows`, `--disable-renderer-backgrounding` and `--disable-background-timer-throttling`, in both the launchd plist and `launch-chrome-cdp.sh`. Without them, an asleep display or a covered window made every click time out on "visible, enabled and stable" — measured at 0 animation frames in 2 s, now 80. Troubleshooting gained an entry for the symptom, which looks like a selector bug and is not one.

  Existing installs need to re-run `install-cft.sh` (or reload the plist) to pick up the new flags.

- [#93](https://github.com/eins78/agent-skills/pull/93) [`2811dd6`](https://github.com/eins78/agent-skills/commit/2811dd6a28473283627a90136e937ad58f7bce9a) - **`chrome-browser`** — fixes `chrome-cdp-health`, `chrome-cdp-tabs` and `launch-chrome-cdp` reporting failure on hosts whose `python3` is a version-manager shim.

  Two independent bugs made all three helpers exit non-zero while CDP was in fact healthy:

  - **Availability was tested with `command -v python3`.** An asdf or pyenv shim is present on `PATH` but exits non-zero when no version is selected, so the scripts took the python3 branch and it failed. Availability is now probed by running `python3 -c ''`.
  - **The `chrome-cdp-health` fallback pattern had no whitespace tolerance.** Chrome pretty-prints `"webSocketDebuggerUrl": "ws://…"` with a space after the colon, so `grep -o '"webSocketDebuggerUrl":"[^"]*"'` matched nothing. `grep` then exited 1, and under `set -euo pipefail` that aborted the assignment — the script exited 1 ("CDP unreachable") instead of reaching its own "no webSocketDebuggerUrl in payload" branch. Extraction now uses `sed -n`, which tolerates the whitespace and exits 0 on no match.

  `launch-chrome-cdp` and `chrome-cdp-tabs` piped into `python3 -m json.tool` for pretty-printing; both now fall back to raw output instead of failing the script.

  Verified on a host with a broken asdf `python3` shim: all three helpers returned 0 with CDP live, and on a host with a working `python3` behaviour is unchanged.

## 4.3.1

### Patch Changes

- [#53](https://github.com/eins78/agent-skills/pull/53) [`c0b9eaa`](https://github.com/eins78/agent-skills/commit/c0b9eaa61ef0d469460ab8e26426c6006d71c256) - **`chrome-browser`** — documents the conflict with the official `claude-plugins-official/playwright` plugin.

  The official `playwright` plugin from Anthropic's marketplace registers `npx @playwright/mcp@latest` without `--cdp-endpoint`, which causes Playwright to spawn its own bundled Chromium instead of attaching to the CfT instance set up by this skill — defeating the persistent-session purpose entirely. Added a callout in INSTALL.md step 3 with two resolution paths (disable the plugin via `~/.claude/settings.json`, or patch the plugin's bundled `.mcp.json`) plus a verification command.

## 4.3.0

### Minor Changes

- [#77](https://github.com/eins78/agent-skills/pull/77) [`a18adb2`](https://github.com/eins78/agent-skills/commit/a18adb2b99798c08230440c90b0d9b97616b05e9) - **`dossier`** — a dossier has two genres, and the skill only knew one. Adds the research/decision genre split.

  Preflight now asks whether the reader wants to learn the state of a topic and conclude for themselves, or to be handed a ranked recommendation. The answer selects the template and switches EVALUATE and SYNTHESIZE, and the research genre keeps its assessment at the end — so a reader can take the survey and skip the opinion.

- [#77](https://github.com/eins78/agent-skills/pull/77) [`9a01ae1`](https://github.com/eins78/agent-skills/commit/9a01ae1ecc0087fbcd5a0315793e710504e8ee75) - **`dossier`** — adds an `## Insights` section for the interesting-but-not-load-bearing material research turns up.

  Three to six items per dossier, teased from the body so they get read, and held to the same evidence standard as findings. If removing an item would change a finding, it is not an insight — it is a buried finding, and it belongs in the body.

- [#77](https://github.com/eins78/agent-skills/pull/77) [`20d677e`](https://github.com/eins78/agent-skills/commit/20d677e63ee310a86dfc5a5fe8b2eedd762f1a76) - **`dossier`** — adds a REVIEW stage between SYNTHESIZE and DELIVER, run by three fresh-context subagents and enforced by a commit gate.

  The review checklist already existed as an instruction, and was ignorable enough that its own author shipped a dossier violating it about two hours after writing it. Reviewers now run without the research conversation, because a defect survives its author precisely when the author half-remembers the sources.

- [#78](https://github.com/eins78/agent-skills/pull/78) [`6376f89`](https://github.com/eins78/agent-skills/commit/6376f8901d0d504c634db56c8bf36d443b1febac) - **`pandoc`** — `md2kindle-epub.sh` no longer emits EPUBs without a title.

  `dc:title` is required EPUB metadata, but `--title` was optional and its absence produced a spec-invalid book silently. The script now derives a title from the first H1 of the first input, falling back to the output filename.

  **`send-to-kindle`** — adds delivery verification and documents the `E999` failure mode. Kindle ingress validates asynchronously, so every signal available at send time proves only that the mail left; the one real signal is no bounce after a few minutes.

- [#81](https://github.com/eins78/agent-skills/pull/81) [`6bc2e39`](https://github.com/eins78/agent-skills/commit/6bc2e39a9cb300f582f6f7d34d23f29c09d2115f) - **`apple-notes`** — a note's body is not its contents. Adds attachment listing, and the rule that stops a failed search becoming a false conclusion.

  Attachments are separate rows in the Notes database, so a body read cannot see them — which makes it possible to search a note, find nothing, and conclude the document was never there. New `scripts/list-attachments.sh` lists every attachment with its type, title and identifying text, and `--paths` resolves the file on disk.

- [#80](https://github.com/eins78/agent-skills/pull/80) [`c914ab7`](https://github.com/eins78/agent-skills/commit/c914ab7084c46b99f46798816c1ab72d7e45def5) - **`paprika-recipes`** — new skill for reading and creating recipes in Paprika Recipe Manager 3 on macOS.

  The point of it is turning **any** text source into a real recipe — a page the web clipper failed on, prose, a PDF, a photo of a cookbook page. The clipper handles URLs well and nothing else, and until now typing it in by hand was the only alternative.

## 4.2.0

### Minor Changes

- [#74](https://github.com/eins78/agent-skills/pull/74) [`46077b4`](https://github.com/eins78/agent-skills/commit/46077b4ece0c43c59b693ac8ded86e72c42b5f29) - **`apple-mail`** — documents archive search over `.emlx`, the preferred path for old mail or many accounts. Closes [#69](https://github.com/eins78/agent-skills/issues/69).

  A `ripgrep` recipe over `~/Library/Mail` with `scripts/emlx.py` for triage, because the store is not Spotlight-indexed: `mdfind` returns 0 for every query, which reads as "no such mail" but means "no index". Read-only throughout — nothing added sends, deletes or modifies mail.

- [#70](https://github.com/eins78/agent-skills/pull/70) [`5a066fb`](https://github.com/eins78/agent-skills/commit/5a066fbdbd8da3a23fe5acbfd8251c7ceb7e0dc3) - **`apple-mail`** — documents attachment extraction and two `tell`-block gotchas.

  Adds `List attachments` and `Save attachments` commands, plus the `POSIX file` failure inside a `tell application "Mail"` block (`-1728`) and the set of ordinary variable names that collide with Mail's own terminology.

## 4.1.0

### Minor Changes

- [#71](https://github.com/eins78/agent-skills/pull/71) [`b2f1969`](https://github.com/eins78/agent-skills/commit/b2f1969eed4754384bd1f05e662ca3063910991b) - **`send-to-kindle`** — new skill codifying the Kindle/EPUB pipeline, with the `pandoc` script that produces the EPUB.

  Delivery routes and their 2026 status, per-device addressing, size ceilings, and the approved-sender allowlist that drops mail silently. `pandoc` gains `scripts/md2kindle-epub.sh` (markdown → e-reader EPUB with a real TOC and chapter splitting); `dossier` gains a cross-reference in §DELIVER.

## 4.0.0

### Major Changes

- [#65](https://github.com/eins78/agent-skills/pull/65) [`38fb377`](https://github.com/eins78/agent-skills/commit/38fb3779c3d14e8e2d363ec8d5a98bc4d2f2a1f1) - **`text-to-speech`** — **breaking:** the L1 narrative rewrite no longer runs automatically. The driving agent must dispatch an isolated rewrite subagent.

  A nested `claude --print` inherits the calling session's output style and project `CLAUDE.md`, and can leak meta-commentary into the prose — an `★ Insight` block was observed rendered into audio. A bare invocation with no existing `narrative.txt` now fails loudly instead of falling back silently; headless callers opt in with `--allow-inline-llm-rewrite`.

### Minor Changes

- [#67](https://github.com/eins78/agent-skills/pull/67) [`75fc5a6`](https://github.com/eins78/agent-skills/commit/75fc5a6c4bf8e60059c878802e289e9b7387af10) - **`dossier`** — captures cited sources for offline verification.

  GATHER now archives each source as its URL is collected, into a `sources/` folder with an `index.md` mapping every file back to its citation ID, URL, access date and hash. Needs only `curl` and `awk`; `monolith` and `pandoc` improve quality when present. Save Page Now stays opt-in, because it publishes the author's reading list to a permanent public archive.

- [#68](https://github.com/eins78/agent-skills/pull/68) [`a41bd9c`](https://github.com/eins78/agent-skills/commit/a41bd9cacd8124fe4a267a270ae79855cab73c9c) - **`bye`** — removed. [quatico-solutions/agent-skills](https://github.com/quatico-solutions/agent-skills) is now its single maintained home.

  It lived in both repos under the same version label but with diverged content, so a fix to one copy silently left the other wrong.

## 3.2.0

### Minor Changes

- [#62](https://github.com/eins78/agent-skills/pull/62) [`8008cbc`](https://github.com/eins78/agent-skills/commit/8008cbc53eff19bbebf7147ad2a30a86dfadf893) - **`ai-council-review`** — new skill: convene ~4 frontier models through OpenRouter for independent parallel reviews of a PR, plan or files.

  Zero-runtime-dependency Node scripts with per-model retry and timeout handling, live-pricing cost estimates, and a two-tier budget gate that refuses outright above the cap — nothing is sent in either case. Requires `OPENROUTER_API_KEY`, and SKILL.md carries an explicit consent note because reviewed content leaves the machine for third-party providers.

- [#62](https://github.com/eins78/agent-skills/pull/62) [`ab95045`](https://github.com/eins78/agent-skills/commit/ab950457075eab57c477a9470356adc8a9ec9dd8) - **`ai-council-review`** — anonymises member identities during synthesis and adds correlated-error guardrails.

  Reviews, clusters and the manifest carry shuffled `member-A`… labels, with the label-to-model mapping read only at report time, to counter model brand and self-preference bias. Unanimity no longer grants a verification exemption.

## 3.1.0

### Minor Changes

- [#55](https://github.com/eins78/agent-skills/pull/55) [`8796c22`](https://github.com/eins78/agent-skills/commit/8796c229b25c687ee13571c9bc3d36a33abaafd4) - **`chrome-browser`** — hardens tool selection and cold-start behaviour, and ships recovery helpers on PATH.

  Names the lookalike browser MCPs as forbidden, so a cold agent does not silently switch to them when Playwright errors transiently, and adds an activation preflight — the audit found real failures cluster in the first 30–60 seconds after skill load. **Upgraders from v1.3 must unload and remove the old launchd plist first**; see INSTALL.md §2.

- [#54](https://github.com/eins78/agent-skills/pull/54) [`93d9673`](https://github.com/eins78/agent-skills/commit/93d967323973f840c4cb9bdbf0cb559b4496896a) - **`pandoc`** — adds a compact A4 print recipe and `scripts/md2pdf-print.sh`.

  Pipes markdown through pandoc into headless Chrome `--print-to-pdf`, replacing Marked 2's PDF export on macOS 26.x, which clips 5–10pt off the left edge in every style. Pandoc has no Chrome `--pdf-engine`, so a shell wrapper is the canonical pattern.

## 3.0.0

### Major Changes

- [#59](https://github.com/eins78/agent-skills/pull/59) [`1f82c67`](https://github.com/eins78/agent-skills/commit/1f82c6721d906cecf23b05f03d37552eb0a79318) - **`tracer-bullets`** and **`typescript-strict-patterns`** — removed; both moved to their proper homes.

  `tracer-bullets` → [plot-pm/plot](https://github.com/plot-pm/plot), which is where its companion commands live; `typescript-strict-patterns` → [quatico-solutions/agent-skills](https://github.com/quatico-solutions/agent-skills), the company-wide pool. Breaking for anyone installing them from this marketplace — reinstall from the new homes.

## 2.7.1

### Patch Changes

- [#57](https://github.com/eins78/agent-skills/pull/57) [`6267f10`](https://github.com/eins78/agent-skills/commit/6267f10c4d9a04648de95fc58614c04e1e6f4529) - **`dossier`** — collapses unpublished dossiers to a single current version ([#56](https://github.com/eins78/agent-skills/issues/56)).

  Mid-session corrections used to accumulate in the body as "Revision note" blocks, `rev. <date>` suffixes and "first draft framed X" phrasing. That edit history is noise to any reader who was not in the authoring session; it belongs in commit messages.

## 2.7.0

### Minor Changes

- [#51](https://github.com/eins78/agent-skills/pull/51) [`b48aaf1`](https://github.com/eins78/agent-skills/commit/b48aaf1fd42f32d1cde402b7083f4d1ac0a51b53) - **`chrome-browser`** — surfaces tool-selection rules and page-handling gotchas, and installs a stable `launch-chrome-cdp` symlink.

  Covers `innerText` rather than `textContent` for SPAs, batch crawling inside `browser_run_code`, the absent `require('fs')`, Cloudflare patience and rate-limit guidance, plus an expanded "running but hung" troubleshooting checklist.

## 2.6.0

### Minor Changes

- [#49](https://github.com/eins78/agent-skills/pull/49) [`89c204b`](https://github.com/eins78/agent-skills/commit/89c204bfa7c99850a6282adb63dc28962a4c9c3c) - **`text-to-speech`** and **`private-podcast-feed`** — two new skills extracted from the tts-shootout experiment.

  `text-to-speech` turns a text document into an MP3, currently backed by Kokoro-82M behind a swappable backend. `private-podcast-feed` builds a private RSS+MP3 feed for self-subscription, with `itunes:block`, token-prefixed URLs and ID3 chapters.

## 2.5.0

### Minor Changes

- [#43](https://github.com/eins78/agent-skills/pull/43) [`5a76700`](https://github.com/eins78/agent-skills/commit/5a7670028b0fb0e097cb36156d7b7a4e556e9711) - **`ballot`** — new skill for decisions that happen async, plus a preflight gate and clickable citations for **`dossier`**.

  `ballot` produces one decision file per reviewer, for decisions reviewed over chat, on a PR, or after the session ends. `dossier` gains a step-0 preflight that checks a research request is specific and unambiguous before starting, and reference-link citations that click through in GitHub, Obsidian, Bitbucket and Confluence.

- [#45](https://github.com/eins78/agent-skills/pull/45) [`bf78f1b`](https://github.com/eins78/agent-skills/commit/bf78f1b088aad959a9d74b4b4017a27b5681fcb3) - **`dossier`** and **`ballot`** — add an `evals/` harness for the reviewer checklists.

  16 scorers, 10 mechanical and 6 LLM-as-judge, cost-gated behind `EVAL_MODE=full`. Runs locally via `pnpm evals`; no CI wiring.

- [#48](https://github.com/eins78/agent-skills/pull/48) [`7134d48`](https://github.com/eins78/agent-skills/commit/7134d48be633e0c390f3c4af5dca1d1ef4582a61) - **`pdf-zine`** — new skill wrapping the [`pdf2zine`](https://github.com/eins78/pdf2zine) CLI, which turns a PDF into a fold-and-print booklet.

  A4 sheets, double-sided short-edge flip, folded to A5. Written discovery-first so agents reach for it instead of hand-rolling Ghostscript or `pdfjam` imposition.

## 2.4.1

### Patch Changes

- [`ec71cb1`](https://github.com/eins78/agent-skills/commit/ec71cb1ee54f5d1a8966fd665ebb93625aa06916) - **`dossier`** — adds commercial-bias flagging to source evaluation.

  Flag a source's commercial incentive explicitly in the output rather than silently down-weighting it. From a [`@young.mete` Threads post](https://www.threads.com/@young.mete/post/DXPjx_JDuMR).

## 2.4.0

### Minor Changes

- [#40](https://github.com/eins78/agent-skills/pull/40) [`549cfe3`](https://github.com/eins78/agent-skills/commit/549cfe36615e0353fd704c24b5622322fea0fc50) - **`chrome-browser`** — expands and consolidates the Chrome automation flags.

  Disables password checks, the AI mode badge, tab organisation, autofill, media routing and background networking, grouped by category with inline comments.

## 2.3.1

### Patch Changes

- [#38](https://github.com/eins78/agent-skills/pull/38) [`e27a458`](https://github.com/eins78/agent-skills/commit/e27a4584d58a241f03902b56df232e63ac27ffc3) - Release pipeline — the version now appears in the release commit message and PR title (`release: 2.3.0` rather than `chore: release`).

## 2.3.0

### Minor Changes

- [#33](https://github.com/eins78/agent-skills/pull/33) [`5b01b37`](https://github.com/eins78/agent-skills/commit/5b01b375ea74c21dc04413087e8d1fc8d1de465c) - **`typescript-strict-patterns`** — graduates from `1.0.0-beta.1` to stable `1.0.0`.

### Patch Changes

- [#36](https://github.com/eins78/agent-skills/pull/36) [`8dad438`](https://github.com/eins78/agent-skills/commit/8dad438e5717b4521b97a14ed869c396879de5bb) - **`bump-skill-versions.sh`** — fixes an unbound-variable error when no changeset carries a skill version bump.

## 2.2.0

### Minor Changes

- [#26](https://github.com/eins78/agent-skills/pull/26) [`a9a9ebc`](https://github.com/eins78/agent-skills/commit/a9a9ebcd22ad1758306862e96bd3baf84f3ffa6f) - **`lab-notes`** — new skill for structured experiment management.

  Rigorous and Freeform modes, append-only running logs, and formal verdicts.

- [#27](https://github.com/eins78/agent-skills/pull/27) [`ab6b1ec`](https://github.com/eins78/agent-skills/commit/ab6b1ec45915cc778cbaa4e29d8c200ede294c89) - **`pandoc`** — new skill teaching agents to use pandoc instead of writing ad-hoc conversion scripts.

  60+ input and 80+ output formats, with a curated manual reference, an installation guide, and advanced topics: Lua filters, citations, slides and templates.

### Patch Changes

- [#28](https://github.com/eins78/agent-skills/pull/28) [`eea8e9b`](https://github.com/eins78/agent-skills/commit/eea8e9becbf749fa538d69ab631ba0b7d61b59ca) - **`dossier`** — removes the Telegram-specific delivery instruction; delivery is the orchestrator's responsibility.
