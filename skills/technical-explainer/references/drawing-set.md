# The drawing set

The starter page (`templates/explainer.template.html`) is a working drawing set. This file says what each piece is for and how to adapt it. Read it together with the page's source: the script is commented at every mechanism.

## Contents

- [The pieces](#the-pieces)
- [The tables behind them](#the-tables-behind-them)
- [Designators](#designators)
- [Status marks](#status-marks)
- [Wires and flags](#wires-and-flags)
- [The step axis](#the-step-axis)
- [Adapting the starter page](#adapting-the-starter-page)
- [What the script does for you](#what-the-script-does-for-you)

## The pieces

| Piece | What it is | Why |
|---|---|---|
| Title block | Kicker, title, one lead sentence; then cells: drawing id, revision, date, part counts, status of the whole, source | The reader learns in ten seconds what the page shows, how current it is and whether the system is built |
| Sheet | A numbered section ("Sheet 1 / 2") with a heading and a plain lead paragraph | One question per sheet. The lead serves the reader who needs the gist |
| Step bar | Previous and next buttons, one button per step, a play button that is also the pause button, the hide switch | Stepping is the main interaction |
| Step caption | Step number, title, a paragraph, the source of the step, three counters | The step is also told in text; the page reads without the drawing |
| Schematic | A frame with a zone grid (columns 1, 2 …, rows A, B …), one box per area, one block per part | The zone reference lets a flag and the text point at a place |
| Figure caption | How to read the drawing | A reader has not seen this notation before |
| Legend | The designator letters of this subject, the status marks in use, the line kinds | The legend is the glossary |
| Parts list | The same parts as a table: designator, name, kind, area, status, source | The drawing's data for a reader who wants to look something up, and for a screen reader |
| Part card | Opens on a tap or a key: designator, name, what it does, the detail, any assumption, its connections as buttons, the source | The detail layer. It never opens on hover |
| Notes sheet | Made from; does not exist yet; assumed, not read; simplified; left out on purpose | The reader learns how far to trust the page |

## The tables behind them

`parts.tsv`, `links.tsv` and `steps.tsv` hold the facts and need a source on every row. `areas.tsv` and `kinds.tsv` hold the vocabulary of this subject. `page.tsv` holds the words of the page itself, so a page in another language changes one file and no script. Three things stay in the HTML: the `lang` attribute, the text shown when scripts are off, and the letter of the hide key.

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

Keep link labels short: two or three words that say what travels ("paid notice", "open orders").

## The step axis

A step is a state of the drawing: `steps.tsv` names the parts that are in focus, and the page dims the rest and shows only the wires between parts in focus. `*` puts every part in focus. Start with an overview step, so the page opens on the whole system.

| The question | The axis | A step is |
|---|---|---|
| How does it work? | One request, one order, one message through the system | The parts that act at this moment |
| What talks to what? | Data flows | One flow from end to end |
| What is proposed? | Today against proposed, or the build order | What exists after this delivery |
| How did it grow? | Time | The parts fitted at this date |

The starter has one sequence of steps. When the subject has several flows (a request, an import, a start-up), choose: one step per flow on the "what talks to what" axis, or a control that picks the flow and a `flow` column in `steps.tsv` that the script filters by. In a traced flow, a part that was in an earlier step can stay lit while the current one is marked; that helps on a long path.

Five to nine steps are enough. For a time axis, add `since` and `until` columns to `parts.tsv`, derive the state of each part per step in the page's script, and extend `build.mjs` so that it checks the dates; do not keep the dates in prose.

## Adapting the starter page

- **A second master drawing** (a timeline, a second view): add a `<section class="sheet">` (the page numbers the sheets itself), and add a table and a block for its data to `build.mjs` (`TABLES`) and to the page.
- **A small static figure** (a formula, a before-and-after): write it by hand as inline SVG, with `<title>`, a caption and text labels. Use the tokens (`var(--ink)`), never a colour value.
- **A figure to scale** (limit bars, durations): one scale for the whole figure, labelled ticks, the unit in the caption.
- **More than about 40 parts**: one sheet per subsystem, and an overview sheet whose blocks are the subsystems.
- **Two readers who need different depth**: the card already has two levels (`what`, `detail`). If whole paragraphs or sheets are for one reader only, add one switch that names the two readers, mark the optional boxes with a word ("Detail", "Note"), keep both readers' text in the page, and remember the choice like the hide switch. The gist reader's view is the default, and nothing a reader needs to judge a fact is behind the switch.
- **Another language**: set `lang` in `page.tsv` and translate its values; the script sets the page's language from it, and words of 12 letters and more then break by that language's rules. The date stays `YYYY-MM-DD`. Three strings stay in the HTML: the text shown when scripts are off, the letter of the hide key, and the `lang` attribute a reader sees before the script runs. Check the longest part name at 390 px: a compound word is cut with an ellipsis in its block.
- **More than five owned areas**: the starter has five concept colours and then uses them again. Add tokens `--c6` and up on both surfaces, measured for contrast, or group the areas.
- **Motion**: the starter moves only between steps. Anything that moves by itself needs a pause button and must stop under `prefers-reduced-motion`.

Keep these when you adapt: the title block with the status of the whole, a lead paragraph on every sheet, the caption and the legend, the parts list, the notes sheet, and the data blocks written by the build.

## What the script does for you

- Lays the areas out in three, two or one column by the width of the page, so the same drawing works on a phone.
- Measures every name with the page's own fonts and cuts it with an ellipsis where its block ends; the full name is in the card and the parts list.
- Reserves room for the most flags any step needs, so the boxes keep their size from step to step.
- Moves focus into the card when it opens and back to the opener when it closes.
- Remembers the hide switch and the theme in the browser's storage, and works without storage.
