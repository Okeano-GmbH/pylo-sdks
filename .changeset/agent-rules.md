---
"@pylo/core": minor
"@pylo/nextjs": minor
"@pylo/node": minor
"@pylo/expo": minor
---

`pylo generate` writes a pointer to Pylo's Design Guide into `AGENTS.md`, and into `CLAUDE.md` when one exists, so coding agents read how to build on Pylo before they rebuild permissions or computed values in app code. The block sits between `pylo-agent-rules` markers and is updated in place; the rest of the file is left alone. Set `agentRules: false` in `pylo.config.ts` to turn it off.
