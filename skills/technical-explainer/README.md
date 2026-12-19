# technical-explainer

## Purpose

Teaches an agent to turn one system, existing or proposed, into a page that a reader who does not know the system can step through and trust. The skill is a method (frame, collect facts with sources, build, review) plus a working starter page and a build script that checks the fact tables before it writes them into the page.

The page is a drawing set: a title block, an index, one sheet for each question a reader has (what it is made of, how one piece of work moves through it, how it grew, where it runs), part cards, and a notes sheet. Each question's sheet has its own stepped drawing, with a step card beside it that describes the step in words. A request for "how does it work, step by step" is served by the same page: a workflow is a stepped drawing. A long essay is not the right form; see "Why sheets" below.

Not in scope: decision pages, research reports, experiment results, and the short explaining part inside a decision page. `SKILL.md` names these as other kinds of page and needs no other skill for them.

## Tier

Publishable. The skill stands alone: it carries its own page rules and depends on no other skill. The page it produces is plain self-contained HTML. Publishing the page as a [Claude Artifact](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) is one optional section and the only place where a host-specific tool is named.

The schematic look (paper and blueprint surfaces, three typefaces, reference designators, status marks) is part of the skill. There is no theme layer. A user adapts the starter page to the task.

## File structure

```
skills/technical-explainer/
├── SKILL.md                         # the method, the rules, the gates
├── README.md                        # this file
├── references/
│   ├── drawing-set.md               # the pieces of the starter page and how to adapt them
│   ├── review.md                    # fact-check and fresh-reader briefs, the look at the page
│   ├── shareable-copy.md            # boundary.txt, and making a copy to share
│   └── page-rules.md                # layout, surfaces, type, wording, links, drawing, controls
├── templates/
│   ├── explainer.template.html      # starter page: an invented mail-order shop, on five sheets
│   └── data/
│       ├── sheets.tsv                           # the sheets: id, title, lead, kind
│       ├── parts.tsv  links.tsv  steps.tsv      # facts, a source on every row
│       ├── areas.tsv  kinds.tsv  page.tsv       # vocabulary and the page's own words
│       └── boundary.txt                         # what must not be on the page
└── scripts/
    ├── build.mjs                    # checks the tables, then embeds them into the page
    └── gate-test.mjs                # proves every check of build.mjs fails when it should
```

## Scripts and dependencies

- [Node.js](https://nodejs.org/) 22 or newer. Both scripts use built-in modules only: no install step, no runtime dependency. They are `.mjs` with JSDoc types and `// @ts-check`.
- [git](https://git-scm.com/), only for `build.mjs --verify-sources` when a source is a commit id, and for the `sources` cases of `gate-test.mjs`.
- The starter page needs a browser and nothing else. It loads no font, script or image from another host.

`build.mjs` has 21 checks, each with an id (`node scripts/build.mjs --list-checks`). A failing build prints one line per problem as `[check] file:line: what` and does not touch the page.

`sheets.tsv` is optional. A page made before the table existed (skill version 1.0.0-beta.1) has neither the table nor a block for it, and the build checks and writes such a page as before. Two pages from the first test runs were rebuilt with the old build (after adding the `lang` row that version already required), and the new build's `--check` then found both up to date, so the new build writes the same bytes. `references/drawing-set.md` says how to move such a page onto the new starter.

## Testing

Run after any change to the scripts, the tables or the starter page:

```bash
node skills/technical-explainer/scripts/gate-test.mjs
```

It checks that the shipped starter passes and is up to date against its tables, that a copy with real files behind its sources passes `--verify-sources`, and that each of 66 broken copies fails with the right check id and leaves the page unchanged. It fails when `build.mjs` has a check with no breaking case.

It also proves the other direction, because a gate that stops correct work gets switched off: five honest sources that look suspicious pass (a path with the word "inference", a file named `todo.md`, a link with a query string, a folder named `@scope`), and so do a source in words under `--verify-sources`, the last line of a file, a table with an extra column, and 80 source cells generated from a fixed seed, while 10 generated guesses are rejected. A mistyped option stops the run. For the sheets, it proves that a copy turned back into a 1.0.0-beta.1 page (no `sheets.tsv`, one sequence of steps, a typed "Sheet 1" in its lead) builds and is then up to date; that a page with one drawing sheet needs no `sheet` column; that a timeline may mix a year, a month and a day; and that a tag known to git passes `--verify-sources`. Thirty timelines generated from a fixed seed pass as long as their dates go forward, and fail `dates` once two dates are swapped. The generated cases are a plain seeded loop, not a property-testing library, because the scripts take no dependency.

What else was done for version `1.0.0-beta.1`:

- **The starter page in a browser** ([Playwright](https://playwright.dev/) through an [MCP](https://modelcontextprotocol.io/) server, [Chromium](https://www.chromium.org/)): 390 px and 1280 px, light and dark; the body does not scroll sideways at 390 px; one network request (the page itself); an empty console; every control used by keyboard, including focus into the card and back. That browser tool refuses `file:` addresses, so these checks ran against a local web server. Opening from a disk was checked apart, with a headless Chromium that printed the rendered page: the script ran and drew all 14 parts.
- **The fixed starter with a larger system's tables** (40 parts, 69 links, 8 steps, no planned part) at 390 px: eight step buttons of 42 by 44 px, no hide switch, no sideways scroll, an empty console.
- **Contrast** of every token against the sheet on both surfaces, computed with the [WCAG](https://www.w3.org/TR/WCAG22/) contrast formula: text tokens 4.6 to 1 or more, marks 3.1 to 1 or more.
- **A baseline without the skill and a run with it**, on the same task (an explainer for a public repository). See "What the test runs showed" below.

Not tested: publishing as an Artifact, a full page in a language other than English (only the `lang` key and the hyphenation were checked), more than five owned areas, browsers other than Chromium.

## What the test runs showed

The same request ("a page that shows and explains all the parts of this system and how a piece of work moves through it, for a newcomer and for an engineer") was given to two agents for one public repository with about 40 parts. Facts came from a clone only.

| | Without the skill | With only the skill |
|---|---|---|
| Where the facts are | Prose in the HTML, 5,300 words; one list of source files per sheet | 116 table rows, each with a path and a line; 1,800 words on the page |
| What proves a source | The agent's own script: the 27 cited files exist | `build.mjs --verify-sources`: 219 cited paths and lines exist |
| Phone width | No sideways scroll of the body, but the master drawing is 1,000 px wide and scrolls in its box, with text at 7.5 px | The drawing re-flows to one column; no sideways scroll |
| Stepping | Buttons; no arrow keys; no part cards | Buttons, arrow keys, part cards with focus handling |
| Closing part | A list of places where the system's documents disagree | Made from, assumed (six items), simplified, left out |
| Fact-check by another agent | Not done | Done as a gate: 0 rows wrong, 18 of 116 imprecise, 1 wrong sentence in the page's own words |

What the fact-check found is the reason it is a gate. Every cited line existed, so the build was green, and still 18 rows said more than their source: most cited a document where the code said something else. That is now a rule in `SKILL.md` ("A document proves what the document says").

What the run changed in the skill:

- The starter page had no way to write a link, although the rules ask for one at the first mention of a tool. Links are now written as `[text](https://…)`.
- With eight steps the step buttons were 22 px wide on a phone. They now wrap and stay at least 40 px wide.
- With every part built, the hide switch and its counter did nothing. They now step aside.
- The sheet numbers were typed; the page now counts its sheets.
- The starter's own step text typed a count ("four areas"), against the skill's rule.
- `SKILL.md` was silent on documents as sources, on sources that contradict each other, and on a boundary given as a category. It also now states a word budget, which the baseline page exceeded.

Open after the run: with 69 links, the overview step cuts most wire labels with an ellipsis (the full labels are in the cards); `assumed` exists only on parts, so a doubt about a link has to be written on one of its ends; a second master drawing still needs a change to `build.mjs`.

## Why sheets

Version 1.0.0-beta.1 split a page into sheets only when it had more than about 40 parts, and its build supported only one drawing: a second view needed a new table in `build.mjs`, so nobody made one. On the same subject (the public repository from "What the test runs showed", at the same commit), the two pages made with it had one drawing and the notes. The page made without the skill had nine sheets, and the pages the skill was distilled from had three to six, one per question: the parts, the life of one change, the history, where it runs. The skill's author preferred the sheets to the essay form: "all essay forms authored so far did not really click for me", and "with several sheets and inline prose cards […] it much more understanble anyhow."

In version 1.0.0-beta.2 the default is one sheet for each of the reader's questions, and the agent lists those questions before it starts the research. The sheets come from `sheets.tsv`, and a step's text sits in a card beside its drawing.

**The re-test.** An agent with only the changed skill got the same request and the same answers from the owner as in the first run, and nothing was said about sheets. It first wrote down seven questions, then made five sheets: the parts (7 steps), one piece of work done by hand (9), the same work run by agents, station by station (9), a timeline of how the system grew (9 dated commits) and the notes. For each question without a sheet, it gave a reason. The page has 38 parts, 53 links and 34 steps; `--verify-sources` found its 315 paths and 17 commits. In a browser (Chromium through Playwright), at 390 and 1,280 px, in light and dark, no step of any sheet makes the body scroll sideways, the console is empty, and nothing loads from another host.

| On the same subject | Sheets | Words a reader sees at the first step |
|---|---|---|
| Without the skill | 9, one per topic | about 5,100 |
| Skill 1.0.0-beta.1 | 2: one drawing and the notes | about 1,500 |
| Skill 1.0.0-beta.2 | 5: four drawings with steps, and the notes | about 2,600 |

What the re-test changed: the ruler has a tick per month when the history spans less than two years (this one spans nine months); a tag counts as a source under `--verify-sources`; areas shown only on a grouping sheet no longer use up the five colours; and a long area name is cut off before its zone reference.

## A model as the subject

Versions up to 1.0.0-beta.2 were tested on running systems. The first page about a domain model (a state machine, a proposed model with a migration in thirteen deliveries, three formal specifications; code in three repositories) was made with beta.2 as it was. What that run showed, and what changed:

| The run showed | Change |
|---|---|
| The sources were in three repositories, and `--verify-sources` took one. Sources of the other two could only be written as words, which the build does not check | `--verify-sources` can be given once per repository, with a name; `name:path:line` is checked there. Four cases in `gate-test.mjs` |
| The question list had no question for states, for the gap between today and a design, or for what a check covers. The agent had to invent those sheets | Three questions in the list, and the section "When the subject is a model" in `references/drawing-set.md` |
| States, rules, findings and checked properties had no kind; the starter's kinds are all running things | The section says to give each sort its own kind and area |
| A design document one day old described "today's" client behaviour that the client's code no longer had | A rule in `SKILL.md` and a row in its table of rationalizations |
| The page was read before a decision by someone else. Nothing said how far "explain" goes | A rule in `SKILL.md`: name the decision a point belongs to, add no recommendation |
| The moves of a state machine inside one box drew no wire, and the caption did not say so | A sentence in the starter's caption, and a paragraph under "Wires and flags" |

The three new entries under "Known gaps" are what the run could not solve inside the tables.

**The framing test.** Two agents got the same request for an invented subject (a loan model: five states, a design with five checks, six deliveries numbered 0 to 5, 14 differences, property tests, code in two repositories, a steering group that decides). Each did only the framing step. One sample per arm, so this shows a direction and proves little.

| | With 1.0.0-beta.2 | With 1.0.0-beta.3 |
|---|---|---|
| Sources in two repositories | A workaround: `--verify-sources ..` on the parent folder with the repository name in each path. A commit cannot be cited that way | `--verify-sources web=../web --verify-sources jobs=../jobs`, cells `web:src/…:41` |
| A sheet for the states | "How does one loan move today", one step per moment | The same, with a last step for the moves that change no state, and the states in two areas (open, closed) |
| A sheet for what was checked | None; the tests share a sheet with "which repository holds which rule" | One: what was caught, what a pass is worth, what no check covers |
| The design's own numbering | Not mentioned | The title carries the design's number; the lead says that the page counts from 1 |
| The design's recommendations | Reported as facts of the design, with source | Not repeated; each open point names the decision it belongs to |
| Kinds for states, rules, differences | Its own kinds, without being told | Its own kinds |

The last row says that the advice on kinds was not needed by this agent: it is kept short. A second agent that builds a whole model page with the changed skill has not been run.

## Provenance

The pattern comes from six explainers built between October and November 2026, on seven pages:

- a long illustrated page on how a semantic search stack works, with many small interactive figures, and its copy for publication. The interaction rules (nothing on hover only, a pause button on everything that moves) come from it;
- [a drawing set of a personal agent system](https://claude.ai/artifact/NuqLAVBgfkWQdMX7zZtWWq), the first page with the schematic look, the fact tables and the checking build script. `build.mjs` and the starter page are a rewrite of its mechanics for an invented system;
- a monitoring-stack explainer for two audiences, which reused that frame with a new step axis;
- three explainers made at work in the same style: for a search feature, a customer feature and a forms application. One of them added the status marks for planned parts.

The rules in `SKILL.md` are the corrections those pages needed. The rule that a template and rules must ship together, and that a gate must be shown failing, come from an earlier skill for experiment reports.

## Known gaps

- **Only the build is a gate.** `build.mjs` cannot be passed without doing the work. The other items under "Gates before the link goes out" (the look at 390 px, the keyboard pass, the fact-check by another agent) are rules: nothing stops an agent that skips them. A render gate script is planned; it needs a browser library, which would be the skill's first dependency.
- **`--verify-sources` proves that a source exists, not that it says what the row claims.** That is the fact-check's job. It reads the working tree unless the source ends in a commit (`path:line@commit`), and it cannot check a link, a source in words or a revision label that git does not know; it prints how many of each it skipped.
- **Two kinds of drawing.** A sheet is either a schematic (stepped through a flow, a list of areas, or another grouping of the same parts) or a timeline. A sheet that shows a sequence of calls, bars to scale or a hand-drawn figure needs a new kind in the page's script and in `build.mjs`.
- **A link inside one area draws no wire.** A state machine whose states sit in one box shows its moves only in the cards. The reference says how to choose the areas; the page's script has no wire inside a box.
- **A part has one status on every sheet.** A part that exists today and that the target retires cannot be marked as "goes away" on the target's sheet. The difference is then told as a part of its own.
- **Only a part has an `assumed` cell.** A doubt about a link or a step goes into the card of a part it concerns, or into the step's text.
- **A sheet's steps come in one fixed order.** A reader cannot pick a flow within a sheet; a second flow goes on a second sheet.
- **No reader switch.** One earlier page had a switch between two readers. The starter has the two levels of the card and a description of the switch.
- **An extra column is checked, not drawn.** A second dimension on the parts (an origin, an owner) passes the build and reaches the page's data; showing it is a change to the page's script.
- **The boundary finds a name, not a meaning.** It matches a term in any case and with any separators. It does not find a nickname, a translation or a description that gives the name away.
- **The exact typefaces are not embedded.** The starter names them and falls back to system faces, so that it loads nothing. Embedding them is described in `references/page-rules.md` and left to the user.
- **The concept colours were measured for contrast, not tested for colour-blind separation.** The page never relies on colour alone.
- **A timeline has dates, not durations.** A part arrives at one step and can leave at a later one. The ruler has a tick per year, or per month for a history of less than two years; steps a few days apart are lifted onto a second row of marks.
- **The layout is simple.** Areas flow in table order; there is no routing of wires around boxes. Above about 40 parts the page needs one sheet per subsystem.
- **No print styles.**

## Planned improvements

- A render gate script: phone width, console, network, light and dark, as an optional script with a stated dependency.
- The fact-check as a gate: a file with one verdict per row, tied to the row's text, that the build checks, so a row that changed after the review needs a new verdict.
- More kinds of sheet, if real pages need them: a sequence of calls between parts, and bars to scale.
- A notes-file template.
- Feedback from explainers built at work with earlier versions of the pattern.
