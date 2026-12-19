---
name: technical-explainer
description: >-
  Use when asked for a page that shows and explains what one system is made of
  and how it works, for a reader who does not know it — a system that exists or
  one that is proposed. Triggers: technical explainer, explainer page, explainer
  artifact, architecture diagram page, system schematic, interactive
  architecture overview, "show and explain all the parts", "how does X work
  inside", visual aid for a pitch or a hand-over, explain a proposed design.
  Not for decision pages, research reports or experiment results.
license: MIT
metadata:
  author: eins78
  repo: https://github.com/eins78/agent-skills
  version: "1.0.0-beta.2"
---

# Technical Explainer

A technical explainer is one page with one job: a reader who does not know the system can see what it is made of, step through how it works, and trust what the page says. The page is a self-contained HTML file. Its facts live in tables beside it, each fact has a source, and a build script refuses a fact without one.

Trust is the hard part. On the pages this skill comes from, the look was never corrected. What was corrected: facts that were inferred and not read, pages wider than a phone, controls that worked only on hover, and private names on a page meant to be shared.

## Is this an explainer?

| | Explainer | Another kind of page |
|---|---|---|
| Job | Explain one system, existing or proposed | Ask for a decision, rank options, report research or results |
| Content | Facts about that system, each with a source | Options, scores, findings |
| Reader's action | Step through states, open a part, look something up | Tick a box, compare, read to the end |

If the main heading is a question to decide, or the page has options with a recommendation, it is another kind of page. A page that shows one proposed design is an explainer. A page that sets several designs side by side for a choice is not; it can link to one explainer per design. A short explaining part inside a decision page is outside this skill, but the same rules hold there at small size: read facts, a source on each, a caption on each figure, nothing on hover only.

## 1. Frame it before the first line

State the subject, the two readers (one needs the gist, one must judge the details) and the one job of the page. Then, before any research, list the questions a reader has about this system. Copy this list into your notes and fill it in:

```
- [ ] What is it made of?                               → schematic, one step per area
- [ ] How does one request, order or change move?       → schematic, one step per moment
- [ ] How did it grow?                                  → timeline, one step per dated change
- [ ] Where does it run, or who acts on which part?     → schematic grouped by another column,
                                                          or one step per station when the same
                                                          part is handled by different actors
                                                          at different moments
- [ ] What is planned, and in which order?              → schematic, one step per delivery
- [ ] Which states can one thing be in, and what moves it? → schematic: a state is a part, a move is a link
- [ ] Where does today differ from the design?          → schematic: a difference is a part,
                                                          one step per delivery that closes some
- [ ] What was checked, and what does the check not cover? → schematic: a checked rule is a part,
                                                          linked to the part it is about
- [ ] (a question this subject adds)
```

The last three are the questions of a subject that is a model more than a machine: a domain model, a state machine, a set of rules, a formal specification. How to put such a subject into the tables: `${CLAUDE_SKILL_DIR}/references/drawing-set.md`, "When the subject is a model".

A question gets its own sheet when the research finds enough facts to answer it: at least three steps, each with a source. Each sheet has its own lead paragraph and its own steps. The notes sheet comes last.

An explainer is a drawing set with sheets, not a long essay. Looking back on the essay pages made before this skill, its author wrote: "all essay forms authored so far did not really click for me", and "with several sheets and inline prose cards […] it much more understanble anyhow."

Then state these defaults and go on. Ask the owner only what changes the page, and ask while the research runs.

| Decision | Default | Change it when |
|---|---|---|
| Sheets | One sheet for each question from the list above, in the order a reader would ask them, each with a lead paragraph; then the notes | The reader has only one question: one drawing sheet and the notes |
| Stepping axis | Each sheet has its own, set by its question. For "how does it work, step by step": one request or one piece of work moving through the system; a workflow is a stepped drawing | Never one axis for the whole page: a second question gets a second sheet |
| Scope | The system in full; neighbours it uses but does not own as one hatched area | The system has more than about 40 parts: also add one sheet per subsystem, after an overview sheet |
| Two readers | One page: `what` for the gist, `detail` for the judge, both in the card | The two need different sheets: add a reader switch (`${CLAUDE_SKILL_DIR}/references/drawing-set.md`), never two pages |
| Language | The language of the readers, set as `lang` in `page.tsv`; names from the system's code stay as they are | The owner names another one. Ask when the readers and the system's documents differ in language |
| Parts that do not exist | Drawn, marked, with a switch that hides them | Never hidden by default: absence is information |
| What must stay out | **Ask.** There is no default | The owner answers; the answer goes into `boundary.txt` |
| Where the page lives | An HTML file beside its tables, in the repository of the system | The owner wants a link: see "Publish as a Claude Artifact" |

## 2. Collect the facts into the tables

Copy `${CLAUDE_SKILL_DIR}/templates/` to the place of the new page: the starter page and `data/` with seven tables and `boundary.txt`. Rename the page. Then replace the invented example row by row. The starter has four drawing sheets and the notes; keep the sheets your questions need and delete the rest.

| Table | One row per | Columns |
|---|---|---|
| `sheets.tsv` | sheet, in page order | `id`, `title`, `lead`, `kind`: `schematic`, `timeline`, or `notes` for the last sheet. Optional `group` before `kind`: the column of `parts.tsv` that places the parts in areas on this sheet (default `area`) |
| `parts.tsv` | part | `id`, `name`, `kind`, `area`, `what`, `detail`, `status`, `assumed`, `source` |
| `links.tsv` | connection between two parts | `from`, `to`, `label`, `source`; optional `status` before `source`, for a planned link between two parts that exist |
| `steps.tsv` | state of one drawing | `sheet`, `n` (from 1 on each sheet), `title`, `text`, `parts` (ids, or `*` for all), `when` (the date, on a timeline only), `source` |
| `areas.tsv` | box on the sheet | `id`, `name`, `short`, `owned` (`yes` or `no`) |
| `kinds.tsv` | kind of part | `kind`, `letter` (the designator letter), `label` |
| `page.tsv` | word of the page itself | `key`, `value`: title, `lang`, lead paragraphs, the status of the whole, every label |

- **Read, never infer.** A fact goes into a table only after you read it in the system: code, configuration, a log, a commit. The `source` cell is the path with a line (`src/queue.ts:41`), a commit id, or a link. Several sources are separated by `;`.
- **A document proves what the document says.** The system's own documents are a source. For how the system behaves, read the code or the configuration too; a behaviour you read only in a document is stated as such in `assumed`.
- **When two sources disagree, cite both** and state the disagreement in the `assumed` column of the part it concerns. Do not pick one in silence.
- **A table takes extra columns** for a second dimension of the subject (an owner, an origin), anywhere before its last column. The build holds them to the boundary; the page shows them only after you adapt its script.
- **Every part is in a step** on some sheet, or a step names `*`. A sheet draws the parts its steps name, so a part that is not in any step is not drawn anywhere; the `reach` check rejects it.
- **A timeline step names the parts that arrived at its date**, and `-id` for each part that left. Read its `when` like any other fact, from a commit, a tag or a changelog line, and cite that as the step's source.
- **The tables are tab-separated.** An edit can turn a tab into spaces or drop a trailing one; the `fields` check catches it.
- **`what` is one plain sentence** for the reader who needs the gist. `detail` is for the reader who must judge.
- **What you could not read is an assumption.** It goes into the `assumed` column of the part, in words, and the page lists every assumption in its closing part. The build rejects a source cell that says "inferred", "probably" or "?".
- **Counts are computed.** The page counts its parts and numbers its sheets. Never type a count, a date or a price that you did not read, also not in the kicker or a lead; a number nobody measured is an estimate, and the text says on what it rests. Refer to a sheet by its title: the build rejects "Sheet 2" in a cell.

**When the system is proposed**, the method is the same and four things change:

| | Existing system | Proposed system |
|---|---|---|
| Source of a fact | The system itself | The design: a plan, a spec, a decision record, a ticket, each at a stated revision (`plans/returns.md@r2`) |
| What a source proves | It is so | It is planned so. The `status` key of `page.tsv` says who proposed it, at which revision, and that it is not built |
| `status` of a part | `built`; `removed` as the exception | Every part: `built`, `in-progress`, `planned` or `outlook` |
| Stepping axis | A request through the system | Often today against proposed, or the build order |

A planned part never looks built: its mark is a shape and a word, never colour alone. An undecided design is drawn as open, with a line that says what is open; the page does not ask for the decision. When a planned part is built, its row changes status and gets a new source.

**A design ages from the day it is written.** When a design describes today's system ("today the client retries five times"), read that sentence against the code at the commit you name, also when the design is one day old. Where the two differ, the row cites both and its `assumed` cell says which says what. On the page this skill was last tested on, the app had changed a rule on the same day that the design described it.

**When someone else will decide about the design**, the page explains it and stops there. It names the decision that each open point belongs to, with the source of that link. Where the documents name no decision or no delivery for a point, the row says exactly that. The page repeats no recommendation as its own and adds none.

## 3. Build

```bash
node ${CLAUDE_SKILL_DIR}/scripts/build.mjs <dir>                           # check, then write the tables into the page
node ${CLAUDE_SKILL_DIR}/scripts/build.mjs <dir> --check                   # check only; fails when the page is out of date
node ${CLAUDE_SKILL_DIR}/scripts/build.mjs <dir> --verify-sources <repo>   # also prove every cited path, line and commit exists
node ${CLAUDE_SKILL_DIR}/scripts/build.mjs <dir> --verify-sources <repo> --verify-sources api=<repo2>   # a system in several repositories
```

The build needs [Node.js](https://nodejs.org/) 22 or newer and nothing else. It checks the tables (21 checks; `--list-checks` names them), searches every cell and the page for the terms in `boundary.txt`, and only then writes the page's data blocks. A failing build changes nothing. Its first line lists each sheet with its kind and number of steps.

- **Never edit the data blocks in the page by hand.** Change the table, run the build.
- **Run `--verify-sources` whenever the sources are paths in a repository you have.** Without it the build proves only that a source is stated, not that it exists. Read its last line: it counts what it could not check (links, sources in words, revision labels that git does not know).
- **Paths and lines are checked in the working tree.** Check the repository out at the commit that `NOTES.md` names before you verify, or the lines have moved. A source that ends in a commit (`src/queue.ts:41@3f2a9c1`) is checked at that commit, so it still holds after the next change.
- **A system in several repositories gets one `--verify-sources` per repository.** One of them may have no name; give each other one a short name (`api=<path>`) and write its sources with that name in front: `api:src/queue.ts:41`. A source whose name matches no repository you gave fails; it is not passed over.
- **Adapt the starter page to the task**: its sheets (rows of `sheets.tsv`; adding another schematic or timeline needs no change to `build.mjs`), its step axes, its legend, its words. The schematic look (paper and blueprint surfaces, the three typefaces, designators, the status marks) is part of this skill; every explainer starts from it. Details: `${CLAUDE_SKILL_DIR}/references/drawing-set.md`. The page rules it already follows: `${CLAUDE_SKILL_DIR}/references/page-rules.md`.
- **Write `NOTES.md` beside the page**: purpose and readers; the reader's questions, with the sheet that answers each one or the reason it has none; what was left out; each source repository with the commit it was read at; how to rebuild; every number and date that will go stale, and where it comes from.

## 4. The rules

**Structure**
- The head says what the system is and how the page is organised, in one lead sentence. Then the page's own facts: revision, date, counts, status, source.
- One sheet answers one question. Every sheet opens with a plain lead paragraph that a reader outside the field understands. On an interactive sheet it also says how to operate it.
- A step's text sits in the step card beside its drawing (above it on a phone), and the card names the parts of the step as buttons, so the card makes sense without the drawing.
- A drawing set has 400 to 2,500 words of prose. The rest is in the tables, one tap away. A fact that sits only in a paragraph has no source and no check.
- The page closes with what it is made from, what does not exist yet, what was assumed, what was simplified and what was left out on purpose.

**Drawing**
- Every drawing with states is drawn by the page's script from the tables. Only a small static figure is written by hand.
- One colour per concept, with the same meaning in every figure and in the text. Colour is never the only carrier.
- Every arrow has a label. Every figure has a caption that teaches how to read it, and a legend.
- Absence is drawn: planned is dashed, removed is struck through, not owned is hatched.

**Interaction**
- Stepping through states is the main interaction: previous and next buttons, direct choice, and the arrow keys, which step through the reader's current sheet.
- One selection drives everything on its sheet: drawing, step card, counters and parts list move together. Something is selected when the page opens.
- Nothing works only on hover. What is selected looks selected. Everything that moves has a pause button.
- The current step is also described in text, so the page reads without the drawing.
- Each drawing sheet has its own sequence of steps. A second flow goes on a second sheet.

**Wording**
- Plain words, short sentences, no term you coined. One word for one thing, on the whole page.
- The first mention of each tool, product or standard is a link, written as `[text](https://…)` in `page.tsv`, in a part's `what`, `detail` or `assumed`, or in a step's `text`. Link only to an address you read or opened. A name from the system's code (a function, a setting, a table) is written between backticks in the same cells. A source is shown as plain text, not as a link, unless the reader can open it.

**Honesty**
- A simplification is named as one. A fact you could not check is named as an assumption, or left out.
- Nothing from `boundary.txt` is on the page, also not in a source cell.

## 5. Gates before the link goes out

Each item is a thing you did, with its evidence in your report. None can be answered from memory.

```
- [ ] build.mjs exits 0 (with --verify-sources where a repository exists); the output line is in the report
- [ ] The page was opened at 390 px width in light AND in dark, at every step of every sheet: no sideways scroll of the body, no cut text
- [ ] Every control was used with the keyboard only: step, open a part, close it, the hide switch (the page shows it only when a part does not exist today)
- [ ] The browser console is empty, and the page loaded nothing from another host
- [ ] An agent that did not write the page checked every fact against its source (brief: `${CLAUDE_SKILL_DIR}/references/review.md`)
- [ ] What the fact-check found is fixed in the tables, and the build ran again
```

Name the browser tool you used. If you have none, say so and ask the owner to open the page on a phone; do not report the gate as passed. The fact-check and the fresh-reader pass are in `${CLAUDE_SKILL_DIR}/references/review.md`.

## 6. Deliver and update

The page is one HTML file. It opens from a disk, from a repository or from any web server, with no other file, no build tool and no network. Commit it with `data/` and `NOTES.md`. To update: change the tables, build, run the gates on what changed, raise the revision in `page.tsv`.

**A copy to share.** Decide before the first line whether the page may leave its circle. If yes, build to the boundary from the start and no copy is needed. If a private page must be shared later, make a duplicate and leave the original as it is. Steps and the final search: `${CLAUDE_SKILL_DIR}/references/shareable-copy.md`. Sharing is the owner's step, not yours.

### Publish as a Claude Artifact (optional)

Only when the owner asks for a link and the agent has a tool that publishes a [Claude Artifact](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them). Nothing else in this skill needs it. The host changes three things; for the rest, follow the host's own page contract:

- The host supplies the document skeleton. Publish the page's content without its own `<!doctype>`, `<html>`, `<head>` and `<body>` tags, if the host's contract says so.
- Fonts and scripts load only from the hosts the contract allows. The starter page loads nothing, so it passes as it is. If that host serves the three typefaces, link them there; the reader then sees the exact faces.
- A link inside the page (`#part`) must be a bare word, and the host may block printing and downloads. Do not build on either.
- Give the publish a one-word icon and a one-sentence description; the reader sees both before the page.
- An update goes to the same link. Publishing from a new session without the old link makes a second page.

Publish private. The file in the repository stays the source; the link is a copy of it.

## Rationalizations that shipped a bad page

| Thought | What happened |
|---|---|
| "One drawing with good steps covers it." | The first pages made with this skill had one drawing and the notes. The page made without it had nine sheets, and the pages it was distilled from had three to six, one per question. A reader has several questions; one list of steps answers only one of them. |
| "This needs an essay, not a drawing." | The essay pages did not work for their reader; the sheets with prose beside the drawing did. |
| "I know this system." | The first independent fact-check of one page found 9 wrong and 21 imprecise claims. Read the source, cite the line. |
| "The count is in the inventory file." | The file was old. A host count and a go-live date went out wrong. Compute counts; read dates from commits. |
| "The desktop preview looked fine." | Three of four pages were wider than a phone after their first publish. Look at 390 px. |
| "The source column is not reader text." | A private host name reached a page through a source cell. The boundary covers every cell. |
| "A tooltip is enough for the detail." | A reader on a phone cannot hover. The detail goes into a card that a tap or a key opens. |
| "I checked it myself." | The author reads what they meant to write. The fact-check is done by an agent that did not write the page. |
| "The design says what the code does today." | The design was a day old, and the code had moved in between. Read today's behaviour in the code at a named commit, and show a difference as a difference. |
| "It is only planned, the reader will know." | A planned part drawn like a built one is a wrong fact. Mark it, and state the status of the whole in the title block. |
| "I will draw this one by hand, it is faster." | The drawing then disagrees with the parts list after the first change. The script draws from the tables. |
