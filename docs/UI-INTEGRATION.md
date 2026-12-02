# Connecting the existing UI to the meal planner

**Status:** Proposed integration plan. The original proof-of-concept UI is uncommitted on a personal computer and was not available to inspect here. The flows below come from the PRD and accepted ADRs, not from a review of its screens. A local verification harness, if present in this branch, is not the original UI.

## Integration boundary

Keep the UI, same-origin HTTP routes, domain services and PostgreSQL migrations in one Next.js repo. Use the existing visual components where possible. Replace the prototype's data plumbing, not its styling. Keep form input, expanded sections and transient navigation state in React; put recipes, plan choices, checked-off groceries and revisions on the server. Client code must not read the database directly or reimplement ingredient aggregation. Server-rendered reads may call the same application services directly rather than making loopback HTTP requests. Browser mutations use the repository's API contract.

Suggested order once the source is available:

1. Inventory the prototype's package manager and entry point, route/component tree, styles and assets, fixtures, state stores, storage persistence, and mutations. Record which PRD flows exist, what is display-only, and which files are safe to import. Export or commit the source without environment files or local secrets. Record baseline screenshots of the actual desktop and phone layouts, and run existing tests before moving code.
2. Move reusable views and their design assets into the Next.js app. Keep route wrappers and the session boundary separate. Build a small typed adapter from API responses into the existing component props; do not leak database row shapes into props.
3. Replace fixture reads and writes a flow at a time. Start with a manually created recipe, use it in a draft week, finalize explicitly, then shop from the returned list. Remove the corresponding mock persistence only after the real flow works through reloads. Never upload browser-local demo data automatically; treat any real user-entered data as a separate reviewed import.
4. Remove remaining fixtures behind a normal app entry point. Keep deterministic fake data for tests only. Finish keyboard, narrow viewport, signed-out, and second-device checks before calling the original UI migration complete.

## Wiring by flow

| Product flow | Server boundary | UI behavior |
| --- | --- | --- |
| Recipe library and editor | Browse and read recipes; create, edit or archive using the recipe API | Preserve raw ingredient text and distinguish missing quantities from zero. Keep unsaved fields on write errors; confirm archive rather than silently deleting a recipe. |
| Weekly dinner plan | Read by local Monday; write a dated slot with a recipe reference, note, or empty value | Use the server's current week and cutoff instead of the browser's timezone. A free-form note never generates ingredients. Follow the explicit finalized state returned by the server. |
| Finalize or change plan | Finalize explicitly; later edits go through the plan write service | A draft, including any preview, is visibly not a live shopping list. Return updated revision(s) after a write and refetch dependent recipe, plan, or list views as needed. |
| Active weekly shopping | Read the selected week's finalized list; write item decisions and resolve reviews by opaque item ID | Render calculated quantity separately from an absolute override. Distinguish on hand, purchased, excluded, review pending and manually added. Do not assume a checked item still satisfies a changed requirement. |
| Historical week | Load the plan and recipe revisions at the recorded cutoff | Make the week read-only; do not display the current recipe in place of the historical recipe or assume a historical shopping list exists. |
| Household access | Check the session and membership on every private read/write | Block private rendering before authentication. A temporary failure is not the same state as an empty list. Sign out or expire the session cleanly without leaking private cached data. |

## States worth preserving explicitly

- **Loading / empty / failure:** use separate states. Retry safe reads; do not blindly retry an ambiguous mutation. Prevent duplicate submission while a write is pending.
- **Stale revision:** send the version required by the API; keep the unsaved edit visible, fetch latest data, and show the conflict. Do not silently replay a stale edit or apply it to a replacement item whose ID changed after a merge or split.
- **Reconciliation:** show the current amount and source lines alongside prior choices as context. While a review is pending, old checks and overrides are not active. Let each successor resolve independently and surface removed-item acknowledgements separately. Follow [ADR-0004](adr/0004-shopping-list-reconciliation.md).
- **Cutoff and archive:** show a clear locked state for a historical week; also handle server rejection if midnight passed while a form was open. Archived recipes remain readable where referenced but are not offered for new selection.
- **Access / reauthentication:** distinguish session expiry from validation and conflicts. Keep private data out of unauthenticated pages and shared caches.

## Acceptance checks when the source arrives

- Create a real recipe, assign it, finalize, check a grocery item and reload. Confirm changes survive and are visible in a second browser session.
- Change an ingredient quantity for a checked item: see a review warning and prior check as context, not as current coverage. Add a manual item first and verify it survives.
- Simulate two sessions editing the same list: the second write reports stale state and preserves input for explicit resolution.
- Open an old week after changing a referenced recipe: previous content remains visible, edit controls are disabled, and a direct stale write fails.
- Walk the same route with keyboard only and in a narrow mobile viewport; verify labels, focus after errors, and that list/plan status is not communicated by color alone.

References: [PRD](PRD.md), [application/deployment](adr/0001-application-and-deployment.md), [history](adr/0002-persistence-and-history.md), [identity](adr/0003-identity-and-household-access.md).
