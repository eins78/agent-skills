# Review before the link goes out

Two passes, both by an agent that did not write the page. The author cannot do them: the author reads what they meant to write.

## Contents

- [The fact-check](#the-fact-check)
- [The fresh-reader pass](#the-fresh-reader-pass)
- [After a revision: check only the diff](#after-a-revision-check-only-the-diff)
- [The text-dump trap](#the-text-dump-trap)
- [The look at the page](#the-look-at-the-page)

## The fact-check

Every explainer gets one. Give the checker the tables and the system, not your summary of either.

The brief, to adapt:

```
Check the facts of a technical explainer. You did not write it. Assume nothing in it is right.

The tables: <dir>/data/parts.tsv, links.tsv, steps.tsv, page.tsv
The system they describe: <repository path, at commit ...>

For every row of parts.tsv, links.tsv and steps.tsv:
1. Open the source the row cites. If it does not exist or does not say this, the row is WRONG.
2. Read the claim in the row (what, detail, label, text) against the source. Where the row
   describes behaviour and the source is a document, also read the code or the configuration
   for it: a document can be behind the code.
3. Give one verdict: CORRECT, IMPRECISE (true but misleading or too strong), WRONG, or
   CANNOT CHECK (say what you would need).

Then, for page.tsv: check every number, date, name and count in the title, the leads and the notes.
Then say what the page does not show: a part or a link you found in the system that no row has.

Report a table: file and line, verdict, what the source says, the correction. Do not fix anything.
Use only what you read in the system. Do not use what you know about it from elsewhere.
```

Rules for the author:

- **Do not hand over your reasoning.** A checker that is told "the queue retries three times, please confirm" confirms it.
- **A proposed system is checked against its design**, at the revision the page names. "The plan does not say this" is a finding.
- **Fix in the tables, then build.** Every WRONG and every IMPRECISE row changes, or moves its doubt into the `assumed` column. A CANNOT CHECK row is an assumption until someone reads the source.
- **Report the numbers**: how many rows were checked, how many were wrong, what changed.

## The fresh-reader pass

Useful for every page, needed for an essay. A reader who has never seen the system reads the page and says where they stopped understanding.

```
You have never seen the system this page explains. Read the page from the top, once, as its
reader would. Do not read any other file.

Report:
1. In two sentences: what is the system, and what is it made of? (If you cannot say, the head failed.)
2. Every term that is used before it is explained.
3. Every place where you had to read twice, with the sentence.
4. Every control you did not understand how to use, and every figure you could not read.
5. What you still want to know that the page does not say.
```

A subagent that works inside a repository with agent instruction files is not a naive reader: it has read about the system before it reads the page. Run this pass from a folder that holds only the page, or give the page to a model that has no access to the repository.

## After a revision: check only the diff

A second full fact-check costs as much as the first and finds little. After a revision, give the checker the changed rows ([git](https://git-scm.com/) `diff` on `data/`) and the changed sentences, with the same brief. Corrections are where new errors enter: on one page, six sentences that were rewritten after a review held two new wrong claims.

## The text-dump trap

A reviewer that cannot open the page gets a text version. If the script that makes the text version drops the figure numbers, the cross-references or the formulas, the reviewer spends its findings on "reference missing" and "formula empty", and the real errors stay. The text version must carry the same numbering, the same references and the same formulas as the page. Read the first screen of the dump yourself before you send it.

For a drawing set, the tables are the text version. They carry everything the page shows.

## The look at the page

No script in this skill opens a browser; use the browser tool you have. Look at the page, do not only measure it.

| Check | How |
|---|---|
| Phone width | Set the window to 390 px. The body must not scroll sideways: `document.documentElement.scrollWidth <= window.innerWidth`. A wide drawing or table may scroll inside its own box |
| Light and dark | Both, at phone width and at desktop width. Look for text that is hard to read and for a mark that vanished |
| Keyboard | Tab to each control and use it: step, open a part, close it, the hide switch. Focus is always visible, and goes back where it was when a card closes |
| Console and network | No error in the console. No request to another host |
| Steps | Go through every step. The caption, the counters and the parts list follow |
| Reduced motion | With the system setting on, nothing moves by itself |

If you have no browser tool, say so in your report, and ask the owner to open the page on a phone. A gate that was not run is reported as not run.
