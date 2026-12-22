---
"@eins78/agent-skills": minor
---

**`ai-council-review`** — runs on an OpenRouter account that allows only zero-data-retention providers, and the default council changes to fit.

ZDR mode is on by default: a seat with no strict ZDR endpoint is refused before any request, requests are limited to those endpoints, and cost is priced from them. Gemini and the seats without a ZDR endpoint leave the presets; the new `retention-ok` preset (or `--no-zdr`) keeps Gemini for accounts that allow data retention, and `flagship` is removed. Each run now records which provider served every member.

<!--
bumps:
  skills:
    ai-council-review: minor
-->
