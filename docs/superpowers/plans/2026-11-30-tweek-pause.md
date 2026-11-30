# Pause both directions of Tweek synchronization

Keep the current default enabled. Persist the switch in tw_sync_state, shared by devices, and enforce it before every outbound Tweek request. No browser-only preference and no automatic sync when re-enabled.

1. Separate shared row normalization/target discovery and cached state from the sync orchestrator, so local writes and pending exports can reuse them without circular dependencies.
2. While paused, save creations, edits and soft deletions in tw_tasks and retain the remote fields to export in local metadata. Preserve task IDs, event history, ordering, colors, checklists and recurrence links. Use optimistic version checks for concurrent local writes.
3. On an explicit sync, export pending changes before importing remote tasks. Keep failed/newer changes pending; never let imports overwrite pending local data. Serialize sync runs and checkpoint newly created remote IDs before further reads.
4. Add an authenticated settings endpoint and accessible switch to the existing menu. Disable remote sync actions while off; explain that re-enabling requires pressing Sync to send pending changes.
5. Mock database and Tweek for tests covering zero remote calls while paused, all mutation types, resume ordering, failed exports and concurrent changes. Run typecheck, lint, build and a read-only/mock browser check before publishing. Exclude the existing booksData deletion.
