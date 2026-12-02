# First draft implementation plan

**Status:** Proposed for review · 2026-11-23

The first usable path is manual recipe entry → Monday–Thursday meal planning → explicit finalization → a traceable shopping list. The accepted architecture calls for Next.js, TypeScript and PostgreSQL on a home-network Raspberry Pi; private operations require server-side household authorization. This is a proof of concept, not a production launch.

## Ordered slices

1. **Foundation and access.** Choose and document a maintained local authentication solution, account provisioning and recovery, local HTTPS and DNS, and the Pi development and deployment workflow. Scaffold the application, PostgreSQL and migrations. Add two separate local accounts and server-side household membership checks. Verify unauthorized requests are denied. Do not put real household data into an unprotected prototype.
2. **Manual recipes.** Create, edit, search and archive recipes with ordered instructions and original ingredient text, optional structured quantities and units, and incomplete fields. Establish recipe revisions and archive behavior so planned and historical meals stay readable.
3. **Weekly plan.** Show seven days and allow recipes or free-form dinners for Monday–Thursday. Implement local-Monday week identity, future-week editing, optimistic concurrency and the historical cutoff. Preserve recipe content as of the cutoff without relying on a job running at midnight. Offer explicit finalization.
4. **Shopping list.** Finalization creates a list from recipe contributions; display source meals and unresolved quantities. Combine only confidently matching identities and compatible units, using exact quantities and documented conversions. Add manual items, categories, on-hand and purchased states, exclusions and overrides. Recalculate transactionally after recipe or meal changes, following every identity, merge/split and review rule in [ADR-0004](adr/0004-shopping-list-reconciliation.md).
5. **Household validation.** Exercise the complete flow on phone and desktop. Check authorization, stale edits, historical cutoff and recipe changes, fractional quantities, ambiguous ingredients, unit separation, and list reconciliation including merge, split and removed-item review. Record gaps before expanding scope.
6. **Broader release.** After their respective decisions, add Jewish calendar labels, ratings and safely retried Sunday draft generation, then investigate reviewable AI-assisted intake. Location-based times, public recipes and detailed holiday planning remain separate decisions.

## Decisions needed during the first slices

- Foundation: local authentication, bootstrap, recovery and revocation; local HTTPS, DNS and deployment; development and migration workflow.
- History and planning: revision and cutoff design, time-zone-change semantics, stale-edit recovery, and archive behavior.
- Lists: whether multiple future weeks retain lists, list retention, and whether a draft has an editable list or only a labeled preview. ADR-0004's reconciliation rules are already accepted.

Resolve each before implementing the behavior it governs; record choices and their tradeoffs. The first draft can use explicitly labeled sample data during development, but private household access and persistence must be in place before real use.

## Verification and completion

The manual slice is ready for household trial when both approved members can sign in, maintain recipes, plan and finalize a week, and shop from an accurate list; unauthorized access is denied; previous weeks remain read-only with their cutoff recipe content; and concurrent changes and list updates cannot silently discard work. Calendar, scheduling and imports are not prerequisites for validating this manual journey.
