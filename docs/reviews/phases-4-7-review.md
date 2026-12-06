# Phases 4-7 review

Reviewer: Claude. Read: the four phase reports, dependency changes, import /
export / backdrop IO, workspace merge and replace, post-import window refresh,
screen-share protection and click-through wiring. Not run; local results and
CI runs 47538333331, 47539851813, 47541645768 (green) are taken as reported.

**Verdict: accepted.** Careful work. Highlights: no new crates (only Tauri's
own `tray-icon` / `image-png` features); backdrop file names are checked against
path traversal; JSON import validates format, version and size, never lets a
file overwrite `schema_version`, backs up before "Replace everything" and
rebuilds search inside the same transaction; the show/hide hotkey always turns
click-through off first, so a user can never get stuck.

## Blocker (owner)

- Phase 7 CI run 47543646047 did not start: GitHub reports failed payments or a
  spending limit on the `logsar-dev` organization. Fix billing, then re-run CI
  on `main`. Phase 7 is green locally only until then.

## Small follow-ups (do at the start of Phase 8)

1. **Open stickies can show old text after an import.** "Replace everything"
   and "Merge" reload the main window, but a sticky that stays open for a note
   whose body changed gets no `note:changed` event. Emit `note:changed` for every
   imported or replaced note id (or one `notes:reloaded` event that every window
   handles by reloading its notes).
2. **Pre-import backups are never pruned.** `glassnotes-pre-import-*.db` files
   are skipped by daily rotation, so each Replace import adds one forever. Keep
   the newest 3.
