---
"@eins78/agent-skills": patch
---

**`dossier`** — the review commit gate now counts findings the lens reviewers write, not only `### F<n> —`.

Reviewers that headed findings `N1` or `S3` slipped past the gate, so a dossier could be committed with undispositioned findings. The lens prompts now name a heading form per lens (`H`, `S`, `I`), and the gate counts any `### <ID> —` heading plus `**Finding:**` lines against the dispositions.

<!--
bumps:
  skills:
    dossier: patch
-->
