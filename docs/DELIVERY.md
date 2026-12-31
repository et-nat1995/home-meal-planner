# Delivery slices

| Increment | Demo | Verification |
| --- | --- | --- |
| Data and access | Migrate a fresh or existing PoC database; sign in as either provisioned household member | Duplicate migration protection, foreign-key scoping, existing Better Auth access and cross-origin/API checks |
| Recipe library | Save ingredients with unknown or exact quantities, find a recipe by title/tag, edit, archive, and rate without changing its content version | Recipe/rating constraints, revision conflicts, historical recipe links, and real HTTP creation/editing |
| Weekly plan | Choose one dinner per Monday–Thursday, open its recipe, fill untouched slots, move between weeks, and finalize | Cutoff, stale writes and note behavior; Shabbat/major holiday examples |
| Shopping | Finalize, check off an item, edit its recipe, then review the changed requirement alongside preserved manual rows | Exact fractional conversion, merge/split/removal, no silent carryover, and UI interaction tests |
| Sunday operations | Run the due-draft command twice and inspect one durable job result; simulate an outage then catch up | Two concurrent invocations, pinned dates, and preservation of user edits or finalized weeks |

## Provisional defaults

- Household time zone and cutoff are pinned when a week is created. Earlier weeks stay read-only.
- A draft has no editable list. A finalized editable week has one persisted list; shopping history is not exposed.
- Ratings are shared household choices, not per-person votes. Adult 4–5 and kids “yes” prefer a recipe; adult 1–2 and kids “no” lower priority; adult 3 and missing values do not change priority. A recipe planned in the previous two weeks drops below unrated recipes, but stays above disliked ones. A stable week-based tie-breaker avoids random retries. Suggestions never fill a deliberately cleared slot.
- The optional host command uses the household's Sunday noon as the due time and catches up on Monday–Saturday if a run was missed. The operator must configure a timer, review failed outcomes, and test restart behavior on the Pi. The app does not silently draft when a member loads a page.
- The calendar labels Shabbat and major holidays. No times, minor/modern calendar settings UI, or automatic meal restrictions are inferred.

## Before household deployment

1. Sign-in attempts are limited for all visitors together, because a visitor can fake their address. When the HTTPS proxy is chosen, have it overwrite `X-Forwarded-For` and set `trustedProxies` in `src/server/auth.ts` to limit each address separately.
2. Choose local DNS/HTTPS, a Pi service and backup/restore workflow, and a tested password recovery and membership revocation process. Rehearse with synthetic data. There is no deployed app or timer in this branch.
3. Design AI-assisted intake separately: select allowed sources and a provider, confirm processing and retention, and test review-before-save. The working recipe editor supports manual entry, including pasted text and optional source attribution. It does not fetch URLs, send recipe data to providers, parse photos/videos, or authorize an external assistant.
4. Use two phones with synthetic data for the household trial. Confirm narrow-screen usability, independent sessions, and failure recovery before adopting it. Detailed holiday meal planning, Google identity linking, and public recipe publication remain separate work.
