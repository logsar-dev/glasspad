# Phase 2.1 and Phase 3 review

Reviewer: Claude. Read: quit coordinator in `main.rs`, `ready_to_quit`, autosave
retries, `remoteSync.ts`, the 1,000-note test, startup glass from settings.
CI run 47515935886 green on both OSes (as reported).

**Verdict: accepted.** All four 2.1 follow-ups are in: every window flushes
before quit with a 1 s cap, saves are serialized with "Not saved" + retries,
remote edits stay out of Undo, and the 1,000-note list/search test runs in
release CI. Phase 3 matches the brief, with Clear as default at 30% tint.

Owner checks for these phases are collected in `docs/reviews/mac-checklist.md`.
