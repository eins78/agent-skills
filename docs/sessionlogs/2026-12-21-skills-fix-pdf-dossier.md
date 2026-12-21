# skills-fix: dossier commit gate and pandoc phone PDF

**Date:** 2026-12-21
**Source:** Claude Code

## Summary
Two fixes delegated by a coordinating session, shipped as PR 129 (merged 2026-12-21, released as 5.3.0 via PR 130): the `dossier` commit gate now counts the finding ids that lens reviewers actually write, and `pandoc` gained `md2pdf-print.sh --phone` (A5, large type).

## Key Accomplishments
- `dossier`: gate counts any `### <ID> —` heading (capital letters plus a number) and `**Finding:**` lines, taking the larger count; lens prompts now name a heading prefix per lens (H, S, I). New test case 5 in `test-commit-gate.sh`, red first.
- `pandoc`: `--phone` option with `themes/phone-a5.css`, `--keep-html FILE` for tests, `--columns=10000` on both paths, new `wide-table.md` fixture and A4/A5 checks, "PDF for a phone" section in SKILL.md.
- One changeset per skill (dossier patch, pandoc minor).

## Changes Made
- Created: `skills/pandoc/themes/phone-a5.css`, `skills/pandoc/tests/fixtures/wide-table.md`, `.changeset/dossier-gate-lens-ids.md`, `.changeset/pandoc-phone-pdf.md`
- Modified: `.claude-plugin/hooks/review-artifact-present.sh`, `skills/dossier/references/review-lenses.md`, `skills/dossier/tests/test-commit-gate.sh`, `skills/dossier/README.md`, `skills/pandoc/SKILL.md`, `skills/pandoc/README.md`, `skills/pandoc/scripts/md2pdf-print.sh`, `skills/pandoc/tests/test-md2pdf-print.sh`

## Decisions
- Fix both sides of the dossier gate, not one: a reviewer can still invent a heading form, so the `**Finding:**` line is a second signal.
- Apply `--columns=10000` to the default A4 path too: pandoc's fixed `<col>` widths depend on source line length, which is arbitrary. Effect: only tables with a source line over 72 characters change. Accepted by the coordinator.
- History was rewritten once (autosquash) to move the dossier README hunk into the dossier commit; the final tree was unchanged.

## Next Steps
- [ ] Follow-up (out of scope here): `md2kindle-epub.sh` sets `lang=en-US` for every book.
- [ ] `pnpm test` (the `skills` CLI check) was not run in this worktree: no node_modules, and `pnpm install` overwrites `~/.claude/skills`. CI covers it.

## Repository State
- Branch: `worktree-skills-fix` (PR 129 merged)
- Commits: 8e1253a dossier gate, ed0f4c4 pandoc phone PDF
