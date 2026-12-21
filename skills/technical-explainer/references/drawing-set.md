# The drawing set

The starter page (`templates/explainer.template.html`) is a working drawing set with five sheets: three schematics, a timeline and the notes. This file says what each piece is for and how to adapt it. Read it together with the page's source: the script is commented at every mechanism.

## Contents

- [The pieces](#the-pieces)
- [One sheet per question](#one-sheet-per-question)
- [The tables behind them](#the-tables-behind-them)
- [Designators](#designators)
- [Status marks](#status-marks)
- [Wires and flags](#wires-and-flags)
- [The step axis](#the-step-axis)
- [When the subject is a model](#when-the-subject-is-a-model)
- [Adapting the starter page](#adapting-the-starter-page)
- [What the script does for you](#what-the-script-does-for-you)

## The pieces

| Piece | What it is | Why |
|---|---|---|
| Title block | Kicker, title, one lead sentence; then cells: drawing id, revision, date, number of sheets, part counts, status of the whole, source | The reader learns in ten seconds what the page shows, how current it is and whether the system is built |
| Page bar | The index of the sheets (number and title, each a link), the hide switch and the theme switch | The reader sees which questions the page answers and can jump to one. The two switches act on every sheet |
| Sheet | A numbered section ("Sheet 2 / 5") with a heading and a plain lead paragraph, made from one row of `sheets.tsv` | One question per sheet. The lead serves the reader who needs the gist |
| Step bar | Previous and next buttons, one button per step, a play button that is also the pause button | Stepping is the main interaction. Each drawing sheet has its own step bar |
| Step card | Step number (and date, on a timeline), title, a paragraph, the parts of the step as buttons, the source, two or three counters. Beside the drawing on a wide screen, where it stays in view; above the drawing on a phone | The card puts the step into words right next to the drawing, and makes sense without it |
| Schematic | A frame with a zone grid (columns 1, 2 …, rows A, B …), one box per area, one block per part | The zone reference lets a flag and the text point at a place |
| Timeline ruler | One scale with a tick per year (a tick per month when the history spans less than two years) and a numbered mark per step; the schematic below it shows the parts that existed at the step's date | Time is drawn to scale, and the same parts show how the system grew |
| Figure caption | How to read the drawing | A reader has not seen this notation before |
| Legend | The designator letters of this subject, the status marks in use, the line kinds | The legend is the glossary |
| Parts list | The same parts as a table: designator, name, kind, area, status, source | The drawing's data for a reader who wants to look something up, and for a screen reader |
| Part card | Opens on a tap or a key: designator, name, what it does, the detail, any assumption, its connections as buttons, the source | The detail layer. It never opens on hover |
| Notes sheet | Made from; does not exist yet; assumed, not read; simplified; left out on purpose | The reader learns how far to trust the page |

## One sheet per question

A reader has several questions, and one drawing stepped through one sequence answers only one of them. So each question that has enough facts gets a sheet of its own. List the questions before you start the research (the list is in `SKILL.md`, section 1), keep the ones the research can answer with three or more sourced steps, and give each one a row in `sheets.tsv`.

| The question | `kind` | What a step is | The starter's sheet |
|---|---|---|---|
| What is it made of? | `schematic` | An area or a subsystem, after an overview step with `*` | What the shop is made of |
| How does one request, order or change move through it? | `schematic` | The parts that act at this moment. The sheet draws only the parts its steps name | One order, from basket to parcel |
| How did it grow? | `timeline` | A dated change: the parts that arrived (`id`) and left (`-id`) at that date | How the shop grew |
| Where does it run? Who acts on which part? | `schematic` with `group` | A place or an actor. Another column of `parts.tsv` decides which area each part goes in | Where each part runs |
| What is planned, and in which order? | `schematic` | What exists after this delivery | (none) |
| What is assumed, simplified, left out? | `notes` | (no steps; always the last sheet) | Notes |

Order the sheets the way a reader would ask the questions: the parts first, then how one thing moves, then the rest. The page numbers the sheets and builds the index itself. A cell that says "Sheet 2" fails the build, because it would point at the wrong sheet once another sheet is added.

A sheet with more than about 40 parts is hard to read on a phone. Split it into an overview sheet whose steps go through the subsystems, then one sheet per subsystem whose steps name only that subsystem's parts.

Two questions can share one sheet only when they share their steps. "How does an order move" and "how does a return move" are two sheets, not one sheet with ten steps.

## The tables behind them

`parts.tsv`, `links.tsv` and `steps.tsv` hold the facts and need a source on every row. `sheets.tsv` lists the sheets, each with an id, a title, the lead paragraph and a kind. `areas.tsv` and `kinds.tsv` hold the vocabulary of this subject. `page.tsv` holds the words of the page itself, so a page in another language changes one file and no script. Three things stay in the HTML: the `lang` attribute, the text shown when scripts are off, and the letter of the hide key.

In `steps.tsv`, the `sheet` column names the sheet of each step, and the steps of each sheet are numbered from 1. A timeline step has its date in `when` (`2021`, `2021-05` or `2021-05-14`), and the dates must go forward. A schematic sheet with a `group` in `sheets.tsv` places each part in the area named in that column of `parts.tsv` (for example `runs`, which holds area ids such as `server`); a part with an empty cell in that column is not on that sheet. A part may have a value in several such columns. All groupings take their areas from the same `areas.tsv`, and a sheet draws only the areas that hold its parts.

A page without `sheets.tsv` (made before that table existed) has one schematic sheet and the notes, and the build checks it as before. To move such a page onto the new starter, copy its tables next to the new starter page, delete the `tsv-sheets` block from the page, and copy into `page.tsv` the words the build reports as missing (the `words` check lists each one, and the starter's `page.tsv` has them all). The page then shows one schematic and the notes, with the titles from `sheet1_title` and `sheet2_title`. To split it into more sheets, add `sheets.tsv` and its block.

A link is written as `[text](https://…)`. It works in every value of `page.tsv`, in a part's `what`, `detail` and `assumed`, and in a step's `text`. It does not work in a name or a label, because those are drawn inside the SVG.

An area is a box on the sheet: a subsystem, a team, a machine, a stage of a pipeline. Choose areas so that most links run inside an area or between two neighbours. Areas are laid out in table order, row by row; put two areas that talk a lot next to each other in the table. An area with `owned` = `no` is drawn hatched with a dashed outline: something the system uses and does not own.

## Designators

Each part gets a reference designator, as on a circuit board: a letter for its kind and a number that counts the parts of that kind in table order (`U1`, `U2`, `M1`). The text, the parts list and the card can then point at the same part without repeating its name.

The number comes from the place in the table. A new part goes below the last part of its kind, or every later designator of that kind moves and a reader's note "see U3" points at another part.

The letters belong to the subject. Define them in `kinds.tsv`, with a label that explains the kind in plain words; the legend is built from it. Keep the rule, not an alphabet: the letter is the kind, the number is the instance, the legend explains every letter in use.

## Status marks

| `status` | Mark on the block | Counts as "exists today" |
|---|---|---|
| `built` | Solid outline | yes |
| `in-progress` | Thicker outline, hatched fill, tag | yes |
| `planned` | Dashed outline in the accent colour, no fill, tag | no |
| `outlook` | Dotted grey outline, grey text, tag | no |
| `removed` | Dashed red outline, name struck through, tag | no |

Every mark is a shape and a word; the colour only repeats them. The hide switch ("Show only what exists today", key H) removes the parts that do not exist today, and each box shrinks to what is left. An area with nothing left stays as a faded, labelled box, so the reader still sees that it is planned. When every part exists, the switch, its counter and its legend line are not shown.

Use `outlook` for a part that someone has named and nobody has designed. Use `planned` only when a design says what the part will do.

If the subject needs a second dimension (which project a part comes from, which team owns it), add a column for it to `parts.tsv` before `source`, and give it its own legend and its own carrier: a short word on the block beside the status tag, with a colour that only repeats the word, and a column in the parts list. Do not load it onto the status marks. The build accepts the column and holds it to the boundary; drawing it is a change to the page's script.

## Wires and flags

The page does not draw one line per link; that turns into a knot at twenty links. It draws:

- **A wire** between two areas that are neighbours on the sheet, with an arrowhead per direction and the labels of the links it stands for.
- **A flag** at the foot of a box for a link to an area that is not a neighbour. The flag carries the other area's short name and its zone reference.
- **The single links** in the part card, as buttons that jump to the other part.

A wire is dashed when none of its links exists today, and a label in brackets belongs to a link that does not exist today. A link exists today when both of its ends do. For a planned link between two parts that exist, add a `status` column to `links.tsv` before `source` and write `planned` in that row; an empty cell follows the ends.

The card shows the source of every link under its label, so a reader can check a connection the same way as a part.

**A link between two parts in one area draws no wire.** It is only in the two cards. When the links are the point of a sheet (the moves between states, the calls inside one service), choose the areas so that the links you narrate cross from one area to another, and let the caption say where the others are.

Keep link labels short: two or three words that say what travels ("paid notice", "open orders").

## The step axis

A step is a state of one drawing: `steps.tsv` names the parts that are in focus, and the page dims the rest and shows only the wires between parts in focus. `*` puts every part on the sheet in focus. Start the first sheet with an overview step, so the page opens on the whole system. A later sheet can start directly at its first moment.

Each sheet has one axis, set by its question (see the table above). When the subject has several flows (a request, an import, a start-up), each flow gets its own sheet. In a traced flow, a part that was in an earlier step can stay lit while the current one is marked; that helps on a long path.

On a timeline the axis is time. A step names the parts that arrived at its date and, with `-id`, those that left; the page works out which parts existed at each step. A part that arrived at the step's date is drawn with a thick outline, a part that arrives later is faint, and a part that has left is struck through. A part whose status is `removed` is drawn as it looked while it existed. Read every date from a commit, a tag or a changelog line, and cite that as the step's source.

Three to nine steps per sheet are enough.

## When the subject is a model

A domain model, a state machine, a set of rules or a formal specification is drawn with the same tables. What changes is what a part is. Nothing in the build needs a change; the kinds, the areas and the words of the page do.

| The subject has | In the tables | Step axis |
|---|---|---|
| States of one thing, and moves between them | A state is a part with its own `kind`; a move is a link whose label is the name of the move. Group the states into areas by who has the next move, or by open and closed, so that the moves you narrate cross from one area to another | The life of one thing, one step per move; a last step for the moves that change no state |
| A sequence of checks that decides one outcome | The things a check reads or writes are parts; the checks are the steps | One step per check, in the order the code or the design gives, with the outcome of a failure in the text |
| A target model beside today's system | Two sets of parts in the same areas: today's with `built`, the target's with `planned`. Reword the status labels in `page.tsv` to what they mean here (`st_built`: "exists today", `st_planned` and `tag_planned`: "proposed") | Today first, on its own sheets; then the target on its own sheets |
| Differences between today and the target | A difference is a part, with a `kind` of its own and an area for its sort. `what` says the difference; `detail` says how it is known (shown in a run, read from the code) and what closes it | One step per delivery, which names the differences it closes |
| Rules that were checked (tests, a model checker, a proof) | A checked rule is a part in the area of its specification, linked to the part of the model it is about. The link's label is the rule's id | What the check caught, one step per fault; then what a pass is worth; then what no check covers |
| Words that are drafts | The part that carries the word says in `detail` that the word is not confirmed, and who will confirm it | (none of its own) |

Rules that hold for all of these:

- **A thing that does not run is still a part** when the reader must be able to open it and check it: a state, a rule, a finding, a property. Give each sort a row in `kinds.tsv`, so the designator says what it is. Do not press them into "service" and "store".
- **A model has one status and so has each part.** The target is `planned` until it is built, however well it was checked. A specification file exists, so it is `built`; the rule it checks is still `planned`.
- **A fault that was caught is a fact; a pass is a bounded claim.** State the bounds, and say what the author of the check says it does not cover.
- **A number in a design is a claim of the design.** Where the page can count the same thing from a table of the design (rows of a configuration, steps of a plan), count it, and when the two differ write both.
- **A disagreement that belongs to no part** (two totals in one document) goes into the text of the step that it concerns, with both sources.
- **The page's step counter starts at 1.** When the subject numbers its own steps from 0, or names them, put the subject's number in the step title and say in the lead that the two counters differ.

## Adapting the starter page

- **A sheet for a question**: add a row to `sheets.tsv` and its steps to `steps.tsv`. The page's script and `build.mjs` need no change. Delete the starter's sheets that answer none of your reader's questions, together with their steps.
- **A view that is neither a schematic nor a timeline** (a sequence of calls, bars to scale): a new `kind` needs a change to the page's script and to `SHEET_KINDS` in `build.mjs`. Before you add one, check whether a schematic with its own steps or its own `group` answers the question.
- **A small static figure** (a formula, a before-and-after): write it by hand as inline SVG, with `<title>`, a caption and text labels. Use the tokens (`var(--ink)`), never a colour value.
- **A figure to scale** (limit bars, durations): one scale for the whole figure, labelled ticks, the unit in the caption.
- **More than about 40 parts**: add an overview sheet that steps through the subsystems, then one sheet per subsystem whose steps name only that subsystem's parts (see "One sheet per question").
- **Two readers who need different depth**: the card already has two levels (`what`, `detail`). If whole paragraphs or sheets are for one reader only, add one switch that names the two readers, mark the optional boxes with a word ("Detail", "Note"), keep both readers' text in the page, and remember the choice like the hide switch. The gist reader's view is the default, and nothing a reader needs to judge a fact is behind the switch.
- **Another language**: set `lang` in `page.tsv` and translate its values; the script sets the page's language from it, and words of 12 letters and more then break by that language's rules. The date stays `YYYY-MM-DD`. Three strings stay in the HTML: the text shown when scripts are off, the letter of the hide key, and the `lang` attribute a reader sees before the script runs. Check the longest part name at 390 px: a compound word is cut with an ellipsis in its block.
- **More than five owned areas**: the starter has five concept colours. Two areas on the same sheet never share a colour as long as the sheet has at most five owned areas, and an area shown only on a grouping sheet takes the least-used colour. When one sheet has more than five owned areas, some colours repeat: add tokens `--c6` and up on both surfaces, measured for contrast, or group the areas.
- **Motion**: the starter moves only between steps. Anything that moves by itself needs a pause button and must stop under `prefers-reduced-motion`.

Keep these when you adapt: the title block with the status of the whole, the index of the sheets, a lead paragraph on every sheet, the step card beside the drawing, the caption and the legend, the parts list, the notes sheet, and the data blocks written by the build.

## What the script does for you

- Makes one section per row of `sheets.tsv` from the two templates in the page, numbers the sections and lists them in the index.
- Lays the areas out in three, two or one column by the width of the drawing, so the same drawing works on a phone. On a screen 1,120 px wide or wider, the step card takes a 320 px column beside the drawing and stays in view while the drawing scrolls.
- Uses the arrow keys to step through the sheet that has focus or, failing that, the drawing sheet that fills most of the window. Plays only one sheet at a time.
- Marks a selected part on every sheet and in every list.
- Measures every name with the page's own fonts and cuts it with an ellipsis where its block ends; the full name is in the card and the parts list.
- Reserves room for the most flags any step needs, so the boxes keep their size from step to step.
- Moves focus into the card when it opens and back to the opener when it closes.
- Remembers the hide switch and the theme in the browser's storage, and works without storage.
