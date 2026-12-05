# Phase 2 review

Reviewer: Claude. Scope: the editor, autosave, notes store, App wiring, async
commands, title/preview derivation and the database error dialog were read.
Nothing was run; CI run 47486426592 (green on both OSes) and the agent's local
results are taken as reported.

**Verdict: accepted, with four small follow-ups before Phase 3.** All five
Phase 1 review items were done well: commands run off the UI thread through
`spawn_blocking`, the list sends 160-char previews, titles drop Markdown
markers, the database error dialog offers the backups folder, and the editor
refuses incoming updates while it has unsaved text. 25 Vitest and 20 Rust tests.

## Follow-ups (Phase 2.1, do before Phase 3)

1. **Quitting the app can lose the last 300 ms of typing.** Pending text is
   flushed when a window closes, but Cmd+Q / Quit from the menu exits the app
   without firing the window close event, and `beforeunload` cannot wait for an
   async save. Fix in Rust: handle `RunEvent::ExitRequested`, call
   `api.prevent_exit()`, emit `app:will-quit` to all windows, let each window
   flush and call a `ready_to_quit` command, then exit when all windows have
   answered or after 1 second.
2. **Saves can overlap, and a failed save is never retried.**
   `AutosaveController.flush` does not wait for the previous save, and saves now
   run on a thread pool, so two saves for one note can finish in the wrong order
   and leave older text in the database (rare: needs a save slower than 300 ms).
   If `update_note` fails, the status stays "Saving" and the text is only in the
   editor. Fix: chain saves so one note has at most one save in flight (the
   newest text wins); on error show "Not saved" in the title bar, keep the note
   dirty and retry after 1 s, 2 s, 5 s.
3. **Undo can undo another window's change.** The editor applies remote updates
   as normal edits, so Cmd+Z reverts them. Add
   `Transaction.addToHistory.of(false)` to that dispatch in `MarkdownEditor.tsx`.
4. **The 1,000-note target is not measured.** Add a cargo test that inserts
   1,000 notes of about 2 KB and asserts `list_notes` and `search_notes` each
   finish in under 50 ms (release mode in CI is fine; skip the assertion in debug).

## Owner checks

- [ ] Use the app as a daily notepad for a few days (brief asks for a week).
- [ ] Type, then press Cmd+Q right away: after relaunch the text is there
      (expected to fail until follow-up 1 is done).
- [ ] Windows 11 visual check from Phase 0 — still required before Phase 3.
