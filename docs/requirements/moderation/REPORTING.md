# Reporting & Content Moderation

Users can report content they believe violates community standards. A confirmed report creates or
updates a pending `moderation_reports` row in the database. The canonical review queue is the
`moderation_reports` table itself; admin tooling reads pending rows directly. Report integrity checks
still run asynchronously after report creation or update.

Clustered review pages keep current ordering keys separately from the report rows. Mutations and
cascades maintain those keys in the same transaction, so selecting a page does not scan every
report against a heavily reported target. The projection keeps current boundary timestamps;
retention can remove reports without leaving stale cluster keys. Displayed report counts are
bounded reads of the reports themselves. Reporter and reason summaries describe that same sample;
when it is partial, staff see that qualification alongside the compact lower-bound count. Queue
ordering still uses the exact boundary timestamps rather than sampled timestamps or counts.

Judgement freshness and the judgement prompt share one bounded context, so they cannot disagree
because a report arrived between separate reads. Historical judgement metadata retains whether
its count was capped; staff can distinguish that snapshot's precision from the current context.

See also:

- [Actions](../navigation/ACTIONS.md) — Report placement principles
- [Signed-out Actions](../navigation/SIGNED_OUT_ACTIONS.md) — Report is auth-only
- [Moderation Flows](./MODERATION-FLOWS.md) — the automated pipeline around user reports
- [How Moderation Works](../../../articles/how-moderation-works.md) — public-facing overview
- `ts-shared/utils/moderation-policy.mts` — the policy registry report reasons derive from

## Reporter privacy

- The reporter is stored but never exposed to the reported user, who is not notified.
- Staff see full report rows. Community owners and moderators see community-scoped summaries
  without reporter identity, reporter notes, or note-derived AI judgements.
- Pending queues hide reports whose target was deleted, and deleting a post or comment dismisses its
  pending reports.

## Reports about a community moderator's own content

A community moderator, owner or moderator, must not review reports about their own posts or
comments. **User:** the rule covers every moderator, not only the owner (decided on #6964). One rule
decides it: the reported post or comment was written by a current moderator of the community it
belongs to (an active `community_members` row with `role` of `owner` or `moderator`, so it follows
ownership transfers and role changes). User, hostname and RSS targets never match, except that a
community's ban-evasion reports about the moderator are hidden from that moderator too.

- **Author's queue:** the pending report list and the moderation queue leave these reports out for
  the moderator who wrote the content, over REST and MCP. Other moderators of the community see
  them.
- **Author's actions:** resolve, dismiss, claim, warn, escalate, de-escalate and opening the
  moderator-internal thread on such a report fail with 403 for that moderator on every route and
  MCP tool, so hiding them is not the only guard. Other moderators and site staff still use the
  internal thread.
- **Site staff:** the staff `/reports` queue already holds every report, so these reports reach staff
  when the author is the only moderator. The clustered response (`cluster=entity`) adds
  `about_community_moderator` to each cluster, computed on the server, and
  `about_community_moderator=true` limits the page to those clusters. The web queue shows an
  "About community moderator" badge and a filter link. Site staff who moderate a community are not
  restricted.
- **Reporters:** nothing changes for them.

The field is additive for released native clients; see the
[parity matrix](../CLIENT-PARITY-MATRIX.md).
