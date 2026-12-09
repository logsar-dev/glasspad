# Documentation

| Document | What it covers |
|---|---|
| [DEVELOPMENT.md](DEVELOPMENT.md) | Building, running and testing from source; folder layout |
| [RELEASING.md](RELEASING.md) | How a macOS + Windows release is made, signed and published |
| [../CODE_SIGNING_POLICY.md](../CODE_SIGNING_POLICY.md) | How Windows release binaries are built and signed |
| [../CHANGELOG.md](../CHANGELOG.md) | What changed in each version |

## Development log

Glass Notes was built in phases. Each phase had a written brief, a report from the agent that built it, and an independent review. They are kept here as a record of how the app was designed and built.

- [`phases/`](phases/) — the brief for every phase (Phase 0 setup through Phase 8 release, the Windows pass, and later features and fixes)
- [`reports/`](reports/) — what was built in each phase, how it was checked, and decisions made along the way
- [`reviews/`](reviews/) — independent reviews of each phase, plus the hand-test checklists for [macOS](reviews/mac-checklist.md) and [Windows](reviews/windows-checklist.md)
