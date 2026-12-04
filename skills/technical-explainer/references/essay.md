# The essay form

A long page that explains one mechanism from first principles, with many small interactive figures. The model for the form is Bartosz Ciechanowski's [Mechanical Watch](https://ciechanow.ski/mechanical-watch/). This skill has rules for the form and no starter page: every essay is built around its own figures.

## When to choose it

| | Drawing set | Essay |
|---|---|---|
| Question | What is it made of, what talks to what | How does it work inside, step by step |
| Reader's path | Random access: step, tap, look up | Linear, about 30 minutes |
| Text | 400 to 2,000 words; the rest is in the tables | 8,000 to 10,000 words |
| Figures | One master schematic with many states | 20 or more small figures, one idea each |
| Data | Tables with sources | Files computed by the real system |
| Cost | Under an hour to a first version | An evening or more, several drafts, several reviews |

Choose the essay only when the reader must understand a mechanism in depth and the owner asks for that depth. Say what it costs before you start. If the owner wants a map, a meeting aid or a pitch, the drawing set is the form.

## Rules

1. **One idea per figure.** A figure that shows two things teaches neither. Split it.
2. **One shared example drives every figure.** Pick one small, harmless case that every reader understands (one query, one order, one record) and carry it through the whole page. The reader then learns the mechanism, not a new example each time.
3. **Real data.** The numbers in a figure come from the real system: a script runs the system on the shared example and writes a data file, and the figure reads the file. A figure with invented numbers says so in its caption.
4. **An algorithm that runs in the page is a port, and a port is tested.** Check the port's output against the real system's output with a script, and state the result on the page.
5. **Every figure is operated by buttons and keys.** Previous and next beside every slider and every menu. A named selection state. Nothing on hover only. A pause button on everything that moves.
6. **Show where the thing lives, not only how it is layered.** On the pages this form comes from, the figure that showed the real data in its space taught the most; pictures of internal layers looked good and taught little. Put the figure that carries the understanding at the centre, and fold what is optional into a closed `<details>` block.
7. **A closing part with three lists:** what is real, what is simplified, and the sources. A reader who knows the field looks there first.
8. **Sections and figures are numbered,** and every cross-reference in the text resolves to a number that exists.

## The facts ledger

The essay keeps the same discipline as the drawing set with other files:

- A table of claims: one row per claim in the text, with the sentence, the section and the source. The fact-check works from this table.
- The data files that the figures read, each written by a script that is kept beside the page, with the command that ran it.
- A list of what is simplified, written while you simplify and not at the end.

`build.mjs` knows the six tables of the drawing set. For an essay, write a small check of your own in the same manner: every claim has a source, every figure's data file exists and is newer than its script, no term from the boundary list is in any file that ships.

## Review

The essay needs more review than the drawing set, because it has more claims. Plan for a fact-check and a fresh-reader pass on the first draft, and a check of only the changed sentences after each revision. See `review.md`, and mind the text-dump trap there: a reviewer that gets a text version of the page must get the same numbering, formulas and references as the page.

## Privacy

Real data is the strength of the form and its risk. Decide what may ship before the first data script runs. Let the script that packs the page's data files work from an allow-list of fields, not from a list of fields to remove.
