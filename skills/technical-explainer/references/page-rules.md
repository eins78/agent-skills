# Page rules

The rules every explainer page follows. The starter page already follows each one; this file is for the parts you add or change. Each rule has its reason, because a rule without one is dropped under time pressure.

## Contents

- [One file](#one-file)
- [Layout and phone width](#layout-and-phone-width)
- [The two surfaces](#the-two-surfaces)
- [Type](#type)
- [Wording](#wording)
- [Links and sources](#links-and-sources)
- [Drawing](#drawing)
- [Figures to scale](#figures-to-scale)
- [Controls](#controls)

## One file

- The page is one HTML document with its styles, its script and its data inside. No build tool, no server code, no second file. Reason: it must open from a disk, from a repository view and from any web server, today and in five years.
- It loads nothing from another host: no font, no script, no image. Reason: a page that waits for a network fails in a meeting room and leaks its reader's address.
- It works when the browser's storage is blocked. Storage holds only conveniences (the theme, the hide switch).
- Without scripts it says so, and says where the facts are.

## Layout and phone width

- The body never scrolls sideways. A thing that is wider than the screen (a drawing, a table) sits in its own box with `overflow-x: auto`. Reason: a page that slides sideways on a phone was the most frequent defect of all.
- A 16 px gutter at the sides on a phone, or the safe-area inset where that is larger (`max(16px, env(safe-area-inset-left))`). Every grid and flex child that holds text gets `min-width: 0`, or a long word pushes the page wide.
- Long strings (paths, ids) get `overflow-wrap: anywhere`.
- Every drawing re-flows by width: the script lays the areas out in three, two or one column. A drawing that only shrinks becomes unreadable at 390 px.
- The step card sits beside the drawing on a screen 1,120 px wide or wider, and above it on a narrower one, so on a phone the text comes first and the drawing follows.
- The step buttons, the switches and the card's close button are at least 44 px high; a button inside a table row at least 36 px. Reason: a finger.
- The part card is fixed to the bottom of the screen on a phone and leaves the drawing visible above it. Where the step card has its own column, the part card opens on the left, so it never covers the step.
- Check at 390 px before anyone else sees the page.

## The two surfaces

The look has two designed surfaces, not one surface and its inversion: datasheet paper with blue ink in light, a blueprint in dark.

- Every colour is a token on `:root`: ground, sheet, block, three ink steps, two line weights, a ghost for what is not there, one accent, one colour for "removed", then one colour per concept. Reason: the two surfaces need different values for the same role.
- The dark values are defined twice: under `@media (prefers-color-scheme: dark)` for a reader who has not chosen, and under `:root[data-theme="dark"]` for one who has. Keep the two blocks equal.
- No colour value outside the token blocks. An inline SVG figure uses `var(--ink)`.
- Text tokens have a contrast of at least 4.5 to 1 against the sheet, marks at least 3 to 1, on both surfaces. The starter's values were measured: the lowest text token is 4.6 to 1, the lowest mark 3.1 to 1. If you change a value, measure again. The concept colours were not tested for colour-blind separation, which is one more reason for the next rule.
- Colour is never the only carrier. A status is a shape and a word; an area has its name; a line kind has a dash pattern.
- A visible focus state on everything that takes focus.
- Under `prefers-reduced-motion`, transitions are off and nothing moves by itself.

## Type

Three faces, each with one job:

| Face | Starter's stack begins with | Used for |
|---|---|---|
| A condensed display face | [Barlow Condensed](https://fonts.google.com/specimen/Barlow+Condensed) | The title, sheet headings, step titles, big numbers |
| A body face | [Barlow](https://fonts.google.com/specimen/Barlow) | Paragraphs, names of parts |
| A monospace face | [JetBrains Mono](https://www.jetbrains.com/lp/mono/) | Every label, number, id, designator, source and date |

- The starter names these faces and loads none. A reader who has them installed sees them; every other reader sees the next face in the stack (a condensed system face, the system's text face, the system's monospace face). The layout is measured with the face that is in use, so it holds either way.
- To show the exact faces to every reader, embed them in the page as `@font-face` rules with `data:` URLs. All three are under the [SIL Open Font License](https://openfontlicense.org/), which allows that. Do not link a font host from a page that must work from a disk.
- A small scale of sizes. Running text is 13 px or larger. Labels in the monospace face are 9.5 to 12 px, and the smallest are upper-case and letter-spaced; nothing is under 8.5 px.
- Numbers that change or stand in columns use `font-variant-numeric: tabular-nums`.

## Wording

- Plain words and short sentences. A reader outside the field understands every lead paragraph.
- One word for one thing on the whole page. If the parts list says "job", the text does not say "task" for the same thing.
- No term that you coined while you built the page. If the system's own people do not use the word, the reader cannot look it up.
- When the text uses an id or a designator, the name follows it the first time.
- A lead paragraph says what this sheet shows and, if it has controls, how to operate them. It does not praise the system.
- No filler: every sentence carries a fact, an instruction or a caveat.

## Links and sources

- The first mention of each tool, product and standard is a link to its home.
- A name from the system's code is set in the monospace face (backticks in the tables). It is never translated.
- A source is shown as plain text in the monospace face: a path with a line, a commit id, a document with its revision. Make it a link only if every intended reader can open it.
- A source cell is reader text. It is held to the boundary list like every other cell.

## Drawing

- Every arrow has a label. An arrow without one says only "something happens".
- Every figure has a caption that teaches how to read it, a legend for its marks, and a text label on every block. A screen reader gets a label on the figure that states the current step in words.
- The same thing looks the same in every figure: one colour per concept, one mark per status.
- What is absent is drawn: planned is dashed, removed is struck through, not owned is hatched. A switch may hide it; it is never hidden by default.
- Text in the drawing is measured and cut with an ellipsis, never left to overflow its block. The full text is one tap away.
- No line crosses a block. If the links make a knot, draw area-to-area wires and put the single links in the card, as the starter does.

## Figures to scale

A timeline, a set of limit bars, a duration chart:

- One scale for the whole figure, with labelled ticks and the unit in the caption. Two bars on two scales in one figure is a wrong fact.
- A figure that is not to scale says so ("not to scale").
- The values come from a table with sources, like every other fact.
- A value that is an estimate is drawn differently from a measured one (a hollow bar, a dashed end) and named in the legend.

## Controls

- A real `<button>` for everything that is pressed. A block in the SVG that opens a card has `role="button"`, `tabindex="0"`, a label, and reacts to Enter and Space.
- State is in the markup: `aria-current="step"` on the current step, `aria-pressed` on a switch and on the selected part.
- The step caption is a live region, so a screen reader hears the new step.
- When a card opens, focus moves into it. When it closes (button or Escape), focus goes back to the control that opened it.
- A key that the page uses (arrow keys, H) is named beside its control, and is ignored while the reader types in a field or holds a modifier key.
