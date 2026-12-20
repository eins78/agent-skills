---
"@eins78/agent-skills": minor
---

**`pandoc`** — `md2pdf-print.sh --phone` makes an A5 PDF with large type for reading on a phone.

The A4 print PDF at 9 pt is too small on a phone screen. `--phone` adds an A5 stylesheet over the print theme. The script now also passes `--columns=10000` to pandoc, so pipe tables no longer get fixed column widths; the default A4 output changes only for tables with a source line over 72 characters, whose number columns no longer take as much width as the text column.

<!--
bumps:
  skills:
    pandoc: minor
-->
