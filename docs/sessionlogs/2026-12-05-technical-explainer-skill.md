# technical-explainer: building the skill and testing it on a real repository

**Date:** 2026-12-05 (work on 2026-12-04 and 2026-12-05)
**Source:** Claude Code

## Summary

Built the `technical-explainer` skill from a research proposal and a decision ballot: a method, a starter page, a checking build script and a gate test. Tested it by letting one agent build an explainer for a public repository with only the skill, next to a baseline without it. PR #122 was squash-merged as `e5ee99f` after a second review session added fixes.

## Key Accomplishments

- `skills/technical-explainer/`: `SKILL.md`, README, four references, a starter page for an invented mail-order shop with six fact tables, `build.mjs` (17 checks) and `gate-test.mjs`.
- A baseline run without the skill, a run with only the skill, and an independent fact-check of the result. What the runs showed is in the skill's README.
- Three rounds of fixes from the test run, from a last review of the build script, and from the owner's decision to drop the essay form.
- Screenshots of the starter page and the test page for the PR description.

## Changes Made

All under `skills/technical-explainer/`, plus one row in the root `README.md` and `.changeset/20261204-technical-explainer.md`. The commits on the PR branch before the squash:

- `50c323a` add the skill
- `67790c2` fixes from the first test run
- `985f718` `build.mjs` accepts honest sources that look like guesses
- `83bbd41` drop the essay form
- `92df44f`, `90b6964` fixes from the second review session (not this session)

## Decisions

- **Six tables, not three.** `areas.tsv` and `kinds.tsv` hold the subject's vocabulary, and `page.tsv` holds the page's own words, so a page in another language changes one file.
- **No table ends in a column that may be empty.** The first build failed on its own example: an editor had stripped the trailing tab of rows with an empty last cell. `assumed` now sits before `source`.
- **An empty `boundary.txt` fails the build** unless it holds the line `!none`. This turns "ask the owner what must stay out" from a rule into a gate.
- **The guess-word test runs on free text only.** The first version ran on the whole source cell and rejected `src/inference/server.py:3` and any link with a query string. A gate that stops correct work gets switched off, so `gate-test.mjs` now also proves that honest sources pass.
- **The typefaces are named, not embedded.** The starter page loads nothing from another host. A reader without the faces sees system faces; the layout measures text with the face in use.
- **Six colour tokens are darker than on the page the look comes from**, so that text has a contrast of 4.6 to 1 or more and marks 3.1 to 1 or more.
- **The essay form was built and then removed** on the owner's decision. A "how does it work, step by step" request goes to the drawing set's step axis.
- **Version `1.0.0-beta.1` is authored**, so the changeset's `bumps:` block lists no skill.

## What the test taught

- A green build is not a correct page. Every cited line existed, and the fact-check still found 18 of 116 rows imprecise: most cited a document where the code said something else. The fact-check by another agent is the gate that found it.
- The agent without the skill produced a page that looked finished. It lacked line-level sources, a check of them, a drawing that re-flows on a phone, and any check by someone other than its author.
- The skill steers a page toward parts. For a subject that is itself a process, the baseline's choice (the stations of the workflow as the main drawing) fitted the request better. The skill has no process layout for the master drawing.
- Running the starter's layout fixes on the input that broke them (8 steps, no planned part) was a separate step, and it was first forgotten.

## Mistakes worth knowing

- `pnpm install` in a worktree copies that tree's skills into the global skills folder. The tests were run with `pnpm dlx skills add . --list` and with `tsc` from the main checkout.
- The Playwright MCP server was attached to a shared browser with open tabs. The first resize call changed the viewport of one of them. Later checks used an isolated tab, and the PR screenshots a headless browser of their own.
- An early report said this repository has no sessionlog folder. It has `docs/sessionlogs/`; the check had listed only the first lines of `docs/`.

## Next Steps

- [ ] The release: the changeset release PR, a manual step for the owner.
- [ ] A render gate script (phone width, console, network, both themes), as an optional script with a stated dependency.
- [ ] An `assumed` column on links and steps; today a doubt has a place only on a part.
- [ ] A process layout for the master drawing: stages as areas, arrows between rows, a step with what enters, who acts, what leaves and what gates it.
- [ ] The overview step cuts most wire labels when a page has many links.
- [ ] A second sheet needs a change to `build.mjs`; a small manifest of extra tables would remove that.

## Repository State

- Merged: `e5ee99f` technical-explainer: new skill for pages that explain one technical system (#122), on `main`
- Branch of this session: `worktree-explainer-build`, at `83bbd41` plus this sessionlog; the sessionlog commit is local and not pushed
