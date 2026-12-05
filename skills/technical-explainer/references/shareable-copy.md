# A page that may be shared

What may leave the owner's circle is the owner's decision. The skill does not decide what is confidential; it asks, writes the answer into `boundary.txt`, and lets the build enforce it.

## Two ways

| | Build to the boundary from the start | Make a copy later |
|---|---|---|
| When | The owner says at the start that the page may be shared, or you cannot tell | A private page exists and is now to be shared |
| Cost | A few minutes: one question and a list | A redaction pass, and often reworked sections |
| Result | One page | Two pages: the private original and the copy |

Prefer the first. Ask before the first line: "May this page be shared outside …? What must not be on it?" Offer a default list the owner can accept with one word: no host names, no addresses, no names of credentials, no private links, no names of people, customers or employers.

## boundary.txt

One term per line. A plain term matches anywhere, in any letter case, and also where the name is written without its spaces or with other separators, as in a path or an address (`Larkspur Freight` finds `larkspur-freight` and `larkspur_freight`). `/pattern/` is a regular expression. `!none` is the owner's statement that nothing must stay out; the build refuses an empty list without it.

The build searches:

- every cell of every table, the `source` column too. A path such as `hosts/<machine name>.md` names a machine;
- the page itself, outside the data blocks: headings and paragraphs that someone typed into the HTML, also when a term runs over a line break.

When the owner names a category ("no e-mail addresses"), write a pattern for it, and try the pattern on one string it must catch and one it must let pass before you trust it.

Put the real names into the list, not only patterns: the name of the machine, the domain, the customer. A pattern for network addresses (`/\b\d{1,3}(\.\d{1,3}){3}\b/`) is a useful extra line. The list itself names what is private, so `boundary.txt` stays with the tables and does not ship with the page. If the repository is public, keep the real `boundary.txt` out of it and say in `NOTES.md` where it is.

When the boundary takes a name away, the page still has to explain the system. Replace the name by the role ("the mail provider", "a second workspace, shown as one area with counts"), and say under "Left out on purpose" which kinds of things were removed.

## Making a copy later

1. **Duplicate.** Copy the page and its `data/` to a new folder. The private original is not changed, and it keeps its link.
2. **List the terms** with the owner and write `boundary.txt` in the copy.
3. **Run the build.** It fails on every hit. Change the rows: a role for a name, a count for a list.
4. **Look for what a list cannot find**: a screenshot, a figure built from private data, an example that only makes sense with the private data. Replace private data by a harmless subset, and rework the sections that depended on it.
5. **Check the sources.** A source cell is reader text. A private path becomes "internal design note, revision 3", or the row cites a public source. `--verify-sources` counts a source in words as not checked; the original page keeps the proof.
6. **Search the finished file once more** for every removed term, by hand or with [grep](https://www.gnu.org/software/grep/), and report the list of terms you searched for and the count of hits (zero).
7. **Hand the copy to the owner.** Publishing and sharing are the owner's steps.

The copy is a second page with its own revision and its own notes file. A later change to the original does not reach it by itself; `NOTES.md` of the copy says which revision of the original it was made from.
