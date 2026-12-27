# Reporting & Content Moderation

Users can report content they believe violates community standards. Report integrity checks run
asynchronously after a report is created or updated, while the `reportIntegrityDetection` feature
flag is on. It is off at launch; the staff report-integrity screens stay and load empty.

Paid moderation transparency (`moderationTransparency`) and moderation queue claims
(`moderationQueueClaims`) are also off at launch. Turning a flag on restores the feature; the daily
transparency release runs either way.

Displayed report counts, reporter summaries and reason summaries describe one bounded sample of the
reports; when it is partial, staff see that qualification alongside the lower-bound count.

See also:

- [Actions](../navigation/ACTIONS.md) — Report placement principles
- [Signed-out Actions](../navigation/SIGNED_OUT_ACTIONS.md) — Report is auth-only
- [Moderation Flows](./MODERATION-FLOWS.md) — the automated pipeline around user reports
- [How Moderation Works](../../../articles/how-moderation-works.md) — public-facing overview
- `ts-shared/utils/moderation-policy.mts` — the policy registry report reasons derive from

## Reporter privacy

- The reporter is stored but never exposed to the reported user. A moderator's proof request
  notifies the author without identifying the reporter.
- Staff see full report rows. Community owners and moderators see community-scoped summaries
  without reporter identity, reporter notes, or note-derived AI judgements.
- When authors delete their own posts or comments, the system dismisses pending reports without
  sending the author a removal notice.
- When a moderator removes a post or comment, pending reports on it close together.
  Each is marked `actioned` by that moderator. The modlog records one removal and reporters still
  get the report-reviewed notice. The author sees neither the reporter nor the moderator's identity.
  Each report a human moderator changes to `actioned` contributes one accepted `report_resolved` training example
  recording the moderator, target, reason and community. Author deletions and agent actions contribute none.
  Site proof requests stay open across community removal and restoration.
- When an administrator deletes a published post outside a community, the author receives a
  moderator removal notice in the inbox. As with deleted comments, there is no appeal.
  Deleting never-published content sends no removal notice.

## Automod feedback and staff decisions

Reinstate and keep removed on an automod recent action never replace a platform staff clearance
decision, including a review dispute removal, and reinstate never reverses a proof-deadline removal.
Reinstate also leaves a post alone when the latest completed OpenAI check of its current content
rejected it for sexual content involving minors, even one made under an earlier policy revision,
through any recent action including a community rule removal. If that result has been deleted by
retention, the reason recorded on the post decides.
The feedback is still saved. Staff reverse all of these through post clearance. A community removal is
separate: to publish a post that also has one, staff restore it in the community as well.

## Post proof

Verified members on an active paid plan can flag a post for proof. Site moderators can request
proof from the author with a deadline. Dynamic configuration sets the prefilled response period
and the minimum allowed response period, initially seven days and 72 hours. The report stays
pending while proof is requested, and the author receives a notification linking to the post. A
recurring job removes posts with unanswered
requests through the existing appealable moderation flow. An open hold defers that removal. An
upload submitted by the deadline satisfies it even if the author later removes the file.
A separate removal leaves the request pending, so expiry can resume after reinstatement. An edit
to the post leaves a proof-expiry removal in place until it is reversed through moderation.

A member can file an ordinary moderation report and a proof flag for the same post. Staff can act
on each report independently. Public transparency totals count proof flags under Other.

Authors can also attach proof when creating a review or experience. The upload asks authors to
cover account numbers and other personal details. Uploaded files live in encrypted private
storage tied to the post. Only administrators can download them. An administrator verifies a
specific attachment against the post's structured facts, which adds a public badge and settles any
open request. Edits to ratings or structured experience fields, including amounts and dates, clear
the badge and require a fresh verification. Edits to the post's title or body keep the badge.
Settling a report retains the attachment, and author removal clears the verification badge.

Administrators can place and release post-scoped legal holds. An open hold blocks author proof
removal and post deletion. Posts retain evidence until author removal or post deletion.
Administrators must provide a case reference when placing a hold. The hold record keeps that
reference, the post identity, and the placing and releasing actors and times after post deletion.
Released records are removed after the configured retention period, seven years by default.
Copyright restriction holds are scoped to copyright claims, so post holds follow their placement
and release lifecycle with a retained post identity.

## Reports about a community moderator's own content

A community moderator, owner or moderator, must not review reports about their own posts or
comments. The rule covers every moderator, not only the owner. One rule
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
  when the author is the only moderator. The web queue shows an "About community moderator" badge
  and a filter link. Site staff who moderate a community are not restricted.
- **Reporters:** nothing changes for them.
