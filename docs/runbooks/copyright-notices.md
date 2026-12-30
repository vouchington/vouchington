# Copyright Notice Operations

Recovery, activation, and escalation procedures for the durable lifecycle in
[Copyright Notice Lifecycle](../requirements/moderation/COPYRIGHT-NOTICES.md). The
[screening authority contract](../requirements/moderation/COPYRIGHT-NOTICES.md#current-screening-authority)
governs re-screening recovery. This is not legal advice. Production contacts, credentials, response
rosters, and infrastructure identifiers belong in the private operations repository.

Every switch below lives in the audited `copyright` dynamic-config namespace and defaults to off.
Shipping a capability never enables it; enabling is an operator decision recorded in the namespace
history.

## Copyright MCP decision tools

`copyright.mcpDecisionTools` is enabled only by a user with the `developer` role through the
namespace PATCH. The `update_dynamic_config_namespace` MCP tool refuses enablement, so an agent can
never grant itself these tools; setting it to `false` through MCP stays allowed. Before enabling,
review the supported decision groups and exclusions
and authorize the administrator's OAuth client with exact `copyright-notices:write` and
`copyright-notices:read` grants (an admin umbrella grant or API key is insufficient). Disabling hides
the tools; the staff REST decision routes are unaffected.

Email approval through MCP takes the same body as the staff route. Read the raw email in the staff web
interface first, then supply every claimant field, statutory declaration, and hosted image yourself.
The recommendation is guidance only and is not compared with your values. Every decision requires a
rationale, retained as encrypted legal evidence linked to the case or intake separately from the
short-lived [MCP security audit](../overview/architecture/mcp/README.md#per-call-audit).

## DSA statement database

`copyright.dsaSorDatabase` and `copyright.dsaSorDatabaseFrom` default to off and empty. Set the start
date (`YYYY-MM-DD`, UTC) to the real date the Article 19 exemption ended, including its 12-month
run-off; an unset date blocks all enqueueing and HTTP calls even with the switch on. Submissions are
public and irreversible: there is no update, withdrawal, or deletion.

Before activation, complete [Commission onboarding](https://transparency.dsa.ec.europa.eu/page/onboarding-documentation)
and sandbox validation, hand the two worker-only credential variables to the infrastructure owner
through the [env contract](../overview/infrastructure/env-var-contract.md), and get the owner's
approval of the wording and automation. Blank credentials leave work pending with one warning per sweep.

A restriction whose payload cannot be built becomes a terminal failed work item with an `http_<status>`
code and one warning tagged with the restriction id. Fix the data, then replay. Items that exhaust
retries or hit a permanent validation failure dead-letter, reporting ids and status only. Inspect
configuration and the error class before replaying, and never put tokens or response bodies in logs.
An administrator replays a dead-lettered item through the replay route; a payload-build failure is
rebuilt first and returns `{ replayed: false }` while the data still cannot be built. See the
API contract and
[queue recovery matrix](../overview/architecture/queues/README.md).

## DSA transparency report

`copyright.dsaTransparencyReports` gates the staff export (disabled: `404`). The exports contain
aggregate copyright figures only.

Record a durable report only after its period has been closed for at least one day; an earlier
request returns 422. Facts count by when Vouchington recorded them (the row's UUIDv7 id), not by the
arrival date of the email or complaint, which stays stored and displayed. A fact that arrives or is
admitted late therefore lands in the period it was recorded in, and a stored report never changes.
Its EU legal-fact counts cover all EU notices, including those whose policy approval was later
withdrawn. The broader notice-export figures also include the other copyright intake pipelines
defined by the reporting population. A filtered investigation is read-only. Keep the immutable
figures and method snapshot after case deletion.

Publication is the operator's job. Before publishing, add the Service name, merge with the platform's
other moderation figures, and supply the TOTAL row. An empty Value means not computed; never present
it as zero or not applicable. The API report contract
defines the figures and formats.

## Trusted flaggers

The registry is staff API tooling with no web screen, and its routes answer 404 while
`copyright.trustedFlaggerPriority` is off. Staff copy designations by hand from the
Commission's published list; there is no automatic import. An administrator creates an entry with the
entity, linked Vouchington account, awarding Digital Services Coordinator, member state, award date, and
area wording. Record `intellectual_property` only for an intellectual-property designation, otherwise
`other`. Status changes (suspension, reinstatement, revocation) are appended with a reason from the
designation record; revocation is final, and a wrong entry is corrected by revoking and re-creating.

A signed-in EU notice captures an eligible account match at receipt even while
`copyright.trustedFlaggerPriority` is off; guest and UK notices never match, and later entries do not
change earlier notices. Only intellectual-property matches get copyright priority or count in
reporting; every matched notice still needs human review. Priority also requires an unwithdrawn
`eu_dsa` approval ([intake activation](#intake-activation)).

## EU complaints and dispute settlement

`copyright.euRedress` is off by default: new complaints, out-of-court dispute settlement referrals
and supervised complaints answer 404, and the complaint page is not offered. Admitting an emailed
reply as `complaint` answers `409`: the email stays in the staff queue with its receipt time, which the
complaint window uses, so turn the switch on and admit it. Turn it on before approving EU intake, and
leave it on while any EU case is open, because its parties keep these DSA rights. Decisions, outcomes,
implementations and resolutions of filings already on record still work while it is off.

## Queue triage

The staff case queue lists missed restoration deadlines first, then deadlines past escalation or
unassessed court or CCB filings, then other open work, each oldest wait first. Work it top down.
Trusted-flagger matches sort first within their urgency tier but never ahead of a more urgent case.

1. Confirm the original submission and evidence digest exist. Never reconstruct a missing email from
   agent output.
2. For email, compare the structured extraction with the inert original and correct it before
   accepting. Verify each extracted declaration against its recorded source excerpt. If no
   recommendation exists, use the explicit manual-fallback reason; never silently bypass the agent.
3. Confirm the target is an exact Vouchington-hosted placement and preserve its captured revision. Staff
   approval resolves any existing placement whatever its audience. A claimant form only reaches you
   with targets that claimant could open directly; a rightsholder who cannot see the material needs
   the email path. The selection can also name an avatar, profile-link image, topic logo or hero, or
   community profile or banner: verify the displayed surface and immutable setter/uploader provenance.
   See [target parties](../requirements/moderation/COPYRIGHT-NOTICES.md#surface-targets-and-parties).
4. Record missing elements as an assessment and request information; do not silently reject a
   substantially compliant notice for failing to match Vouchington's form wording. For a form-filed case,
   send the request from the case's Guest access section; it goes to the claimant address on the
   notice. A case with no retained claimant email refuses the request.
5. To reject an email or ask for more information, check who will receive the reply. A parsed sender
   receives it. An email with no parsed sender (`failed` or `unparsed`) queues no reply unless you type
   an address; do so only when the original MIME shows a sender worth answering. If a queued reply
   fails or bounces the intake returns to the email-review queue.
   - **Retry reply** appears only for `reply_failed`; it resends the same stored text, recorded under
     your name. A `reply_bounced` item has no retry: contact the sender another way.
   - **Reject email intake** closes the intake without opening a case and needs the rationale (plus the
     manual-fallback reason when no recommendation exists).
   - **Request information** closes the intake the same way and sends your message after the fixed
     reply text, so ask only for what the sender must supply, such as the work and each allegedly
     infringing URL.

   Arrival receipts and staff replies are separate obligations: a receipt failure never raises
   `reply_failed`.

6. While automatic provisional withholding is off, or a notice fails an abuse gate, a clear-screened
   signed-in form waits here like a guest form. Accept it to withhold its targets, or reject it. The
   screen is advisory only.
7. If a signed-in case was provisionally restricted automatically, record a human `confirm`, `modify`,
   or `reverse` decision even when nobody appeals.

### Email authentication and malware verdicts

SPF, DKIM, DMARC, and spam failures add an Authentication risk note. It is context, not a decision: a
real claimant can fail these through a forwarder, so never reject a notice for it alone. Not reported
means unverified, never Pass.

### Quarantined originals

When SES reports malware (Malware: Fail) the original is withheld and the raw `.eml` route answers
`409 COPYRIGHT_EMAIL_QUARANTINED`. Review the parsed text and decide normally; do not look for another
way to open the original, and report a suspected false positive to engineering. For Inconclusive,
Check failed, or Not reported verdicts the download stays available (a sender can force Check failed
with a malformed message, and blocking would keep a valid notice from review). Download only if the
parsed text is not enough, and open it in an isolated environment.

## Intake activation

Keep `COPYRIGHT_INTAKE_ENABLED=false` until all of the following are verified in the target
environment:

- the published address belongs to the registered US designated agent and production inbox routing
  assigns `copyright` only to the trusted `copyright-incoming/` S3 prefix;
- `S3_BUCKET_COPYRIGHT_EVIDENCE` is private, encrypted, versioned, access-logged, retention-reviewed,
  and accessible only to the required workers and authorized evidence tooling;
- form Turnstile secrets, route rate limits, scheduled agent reconciliation, and moderator queues are
  live, and the [review-target page](#review-target-page) warns on late work;
- reversible placement withholding and origin/CDN denial pass end-to-end, with cold and warm cache
  evidence for withhold and restore (the infrastructure change must authorize every placement request
  at the viewer edge, deny direct origin access, publish the delivery registry, and invalidate cached
  paths after a transition);
- receipts, poster notices, approved correspondence, retry/bounce handling, appeal and counter-notice
  workflows are live; and
- the owner has approved the repeat-infringer policy, retention schedule, templates, and staffing, and
  has updated the Terms, Privacy, and Community Guidelines articles and the designated-agent page to
  describe the activated process. The footer must link the Copyright policy, designated-agent status,
  and repeat-infringer policy.

Never approve `uk` without the owner's written sign-off. Do not advertise EU or UK statutory intake until
the owner completes representative appointment and the applicability review. Approval and withdrawal
are administrator-only (copyright jurisdiction policies) and independent of
`COPYRIGHT_INTAKE_ENABLED`; neither authorizes the other.

The switch is the intake kill switch. It stops only new claimant intake (notice forms, staff approval
of an emailed notice, and the email-recommendation and form-screening AI jobs) with `503`. In-case
responses (appeals, counter-notices, guest filings, EU and UK redress and complaints), every staff
decision, and designated-agent email ingest stay open. Manage a downstream outage with the individual
delivery and enforcement controls, not this switch.
[`intake-kill-switch-routes.test.mts`](../../backend/api/v1/copyright-notices/intake-kill-switch-routes.test.mts)
fails when a non-GET copyright route has no class. Staff approval of an already received form intake
can still open a case while the switch is off. EU and UK approval controls new receipts only:
withdrawal does not stop staff from deciding a received notice, delivering its notices, processing
redress, or restoring, which use the approval snapshot on the receipt. Do not route an existing case
through new-intake approval.

The web staff queue uses `territorial_notice_review` for a received notice without a live decision and
`territorial_decision_reopened` after a complaint `revoke` of `no_action`. `restrict` requires one or
more post-image targets and the normal human-compliant assessment; `no_action` has no targets or
withholding. The public explanation goes to the poster and notifier, so keep personal data out of it.

### EU complaints and Art. 21 recording

Review `territorial_redress_review` for a complaint awaiting a decision on the live territorial
decision. Use the staff case's per-recipient informed time and complaint window, not intake time or a
case-wide clock; only sent decision notices count, and a bounced message does not. For an EU guest
notifier, locate the matched reply to the decision email and explicitly admit it as `complaint`; the
window is measured at the reply's `received_at`, so admission delay does not close it. Mail alone
authorizes no change; an account notifier uses the case page.

Record an Art. 21 referral through the dispute-settlement routes in the
API contract.
Check the body name, referral time, and named party against the received case, and record one outcome.
Perform the staff case action first, then record implementation: the referral or outcome itself does
not restore media. UK has no EU filing/complaint UI or Art. 21 recording.

### Intake paused: mail and agent dispatch

Designated-agent email is still ingested while the switch is off: the SES worker and its reconcile
sweep copy each message into the evidence bucket, parse it, link a reply to its case, and list it in
the staff email queue and [review-target page](#review-target-page). Both `S3_BUCKET_SES_INBOUND` and
`S3_BUCKET_COPYRIGHT_EVIDENCE` must be configured wherever mail is received; a
`scheduled_job_config_missing` warning in a deployed environment means a bucket is misconfigured. No
email contents reach a model and no automatic receipt is sent. A sender hears from Vouchington only when
staff act. When the switch is turned on, the reconciler sends every ingested email with no
recommendation and no staff decision to the recommendation job.

The copyright agent dispatch sweeps keep running while off. While off, the email and form-screening jobs hold
back the dispatches that start work for new intake (their agent jobs also check the switch
themselves); the appeal, submission-guidance and saved form-effect jobs keep serving cases already
open. A held-back dispatch stays pending and the first sweep after
enablement sends it. To stop automated withholding during an incident, turn
[`automaticProvisionalWithholding`](#automatic-provisional-withholding) off; the intake switch does not.

### AI execution records

Appeal recommendations, submission guidance, and email recommendations store execution status
with the result. A partial unique index permits one active run per subject. Daily cleanup removes
old admissions without a result or replay identity. Form screening keeps the current attempt and
lease on the intake's work item. A counter-notice review records whether it saw guidance, so
subsequent delivery uses the same disclosure as the original decision.

### Recording an emailed filing while intake is off

Emailed counter-notices and court/CCB filing notices start their section 512(g) clocks on receipt,
and a reply to a message Vouchington sent is matched to its case automatically. Record it from the queue
instead of waiting for the switch:

1. Open the message in the staff email intake queue. Read the inert original and confirm it is a
   filing for the case its reply thread matched.
2. Record it as correspondence with its kind (`supplement`, `appeal`, `counter_notice`, `withdrawal`,
   or `court_or_ccb_hold`), exact target ids for an appeal or counter-notice, the structured fields
   verified against the original, a rationale, and a `manual_fallback_reason` while no recommendation
   exists.
3. To decline an unrelated or incomplete reply, use the correspondence-rejection route with the same
   fallback reason.
4. Recording sends the sender nothing; the staff review queues the deterministic notices as usual.

An email that matched no case is a new notice: staff can reject it, but approval returns `503` until
the switch is on. If it also carries a statutory filing for an existing case, handle it from the
designated-agent inbox, which remains the source of truth for 512(g) clocks until then.

## Automatic provisional withholding

Launch is moderator-first: `automaticProvisionalWithholding` stays `false`. Before enabling it:

- publish the GDPR Article 22 automated-decision disclosure;
- set every abuse gate in the namespace (`automaticWithholdingMinTrustTier`,
  `automaticWithholdingMinAccountAgeDays`, `automaticWithholdingClaimantDailyCap`,
  `automaticWithholdingPosterDailyCap`). They launch unset (-1); while any is unset nothing is withheld
  automatically, so an incomplete setup fails closed. There are no defaults: the owner chooses each,
  and zero is a real value (a cap of 0 refuses every notice); and
- flip the switch with the namespace PATCH, never by editing stored state, because the audited
  off-to-on change opens the automation window.

Enabling does not release a backlog. Automation acts only on notices received after the audited
off-to-on change; earlier clear-screened notices and pending automated assessments stay in the staff
queue (`enforcement_pending`) until a moderator accepts or rejects them. Each automatic restriction
still needs its own human decision. A notice that fails a gate (suspended or too-new claimant, low
trust tier, claimant or poster over its 24-hour cap, or any non-post target) is never dropped and is
not retried when the cap clears; a moderator accepts or rejects it.

The staff case shows the claimant's misuse ledger (withdrawn, rejected on review, reversed by
counter-notice or appeal). Use it when deciding whether to suspend a notifier from the user admin
panel; nothing suspends one automatically. Suspending a notifier reverses their unreviewed automatic
restrictions within a sweep; confirmed restrictions stay. Disabling stops new automated assessments;
pending requests stay unenforced in the queue and existing restrictions stay in place.

## Staydown matching

Exact copies of a moderator-confirmed image always enter the registry and create a "Matching image"
item in the case queue, regardless of `staydownMatching`. This covers earlier copies (found by a
bounded post-commit backfill) and later uploads or placements. One alert is kept per confirmed
image, image record, and uploader; reusing the same image in another post after staff reviewed the
alert does not raise another.

`staydownMatching` stays `false` and controls only similar-looking (perceptual) matching: its
hashing, recording, display, queue items, review-target breaches, and review action. Staydown binds
only an online content-sharing service provider under DSM Directive Article 17(4)(b)-(c), so **the
owner must decide whether Vouchington is one before anyone enables the switch.** See
[Staydown matching](../requirements/moderation/COPYRIGHT-NOTICES.md#staydown-matching).

Copies stay published; the feature never blocks, hides, or delays an upload or post. To triage:

1. Open the case and compare the copy with the confirmed image. A match (especially a
   near-duplicate) can be lawful use (quotation, criticism, review, parody, pastiche); Article 17(7)
   forbids treating a match as a finding.
2. If the copy infringes, handle it through the normal notice workflow.
3. Select **Mark reviewed** so the item leaves the queue. A stale unreviewed item keeps the case in
   the queue and counts toward the review target.

While `staydownMatching` is off, unreviewed perceptual matches leave the queue and case and their
review route answers 404; they return when it is turned on again. Exact matches remain visible and
reviewable whether the switch is on or off.

Lifting a restriction removes its entry and matches. Near-duplicate uploads made while the switch
was off are not matched afterwards. An image confirmed while the switch was off has no perceptual
hash, so turning the switch on later does not match near-duplicates of it, whenever they were
uploaded; exact copies still match. A near-duplicate that uploads before the confirmed image's
perceptual hash exists is matched only when its `staydown-hash` job is replayed.

## Counter-notice and hold handling

1. Keep informal appeals separate from statutory counter-notices.
2. Assess the counter-notice without editing its receipt. A compliant assessment creates one durable
   deadline from the referenced submission's receipt time.
3. Promptly forward the complete counter-notice to the original claimant using the deterministic
   statutory template.
4. Review all case correspondence before restoration and record the exact targets each filing covers.
   Restoration of the whole case stays refused while any admitted court or CCB filing has no
   assessment. Assess the filing by the earliest open counter-notice deadline's `escalation_at`
   (start of business day 14), leaving day 14 to restore if it is rejected. A qualifying filing must
   come from the person who submitted the notification or their authorised agent (compare the email
   sender or guest capability holder with the original notice). A threat, unrelated filing, different
   claimant or material, non-commenced matter, or CCB filing outside the qualifying categories is not
   a hold.
5. Resolve a hold only with an immutable resolution record and staff rationale.
6. The submission-guidance panel is advisory evidence only: it never supplies the assessment or
   changes a deadline, restriction, restoration, or hold. Human review and the recorded filing receipt
   remain the source of statutory timing.

## Repeat-infringer review

1. A second operative incident opens a review without suspending the account. A human confirmation
   creates incidents for the target's strike set: post authors, avatar and profile-link owners, and
   recorded non-administrator community setters. Topic and administrator-set community images are not
   included.
2. Reviewers may record warning or no action, or mark an incident withdrawn, duplicate, or abusive,
   each with a rationale.
3. Only an administrator may restrict or terminate, and only while two operative incidents remain.
   Both use the existing account suspension. Termination refuses unsuspend until an administrator
   records reinstatement, which does not itself unsuspend; do that from the user admin panel. A failed
   decision leaves the review open for retry.
4. Operative incidents and open reviews do not refuse account deletion. Deletion returns `409` while an
   unresolved qualifying legal hold covers a placement the account is a retained party to, or while an
   administrator has an open [preservation hold](#dmca-512h-subpoenas) on the account.
5. An operative incident keeps its case out of the legal purge until review resolves it.

### Restoring when nobody can respond

Deleting the setter or author does not lift withholding or cancel a counter-notice filed first. Without
one, staff can admit emailed correspondence through the appeal/counter-notice path. For a lift on
staff's own initiative, an administrator may call the restriction lift route with a written rationale
when the target has no live responding account (API-only; it refuses a live responder or an already
lifted restriction). Verify the lift record, reversed claimant notice, and restore intent; another
active restriction or court/CCB blocker can still prevent restoration.

## Recovery scans

Continuously surface:

- form intakes without a screening and parsed email intakes without a recommendation;
- provisional restrictions without a final human review, oldest first;
- open deadlines at or past `escalation_at`, and at or past `restoration_deadline_at` as incidents;
- incomplete action intents, and intents rejected because the placement changed;
- placement rows whose PostgreSQL availability differs from the edge delivery registry;
- completed transitions whose CDN invalidation or registry publication is absent;
- undelivered correspondence, bounces, and exhausted delivery retries; and
- agent or parser failures routed to staff.

For a pending restore intent, re-run the copyright eligibility transaction; never mark it complete by
hand. If the placement revision changed, abandon the stale intent through the domain recovery path and
create no replacement until staff confirms the new placement is within the case. For an edge mismatch
after a failed publication, use the media-delivery worker's durable exact-key repair reconciliation;
never manufacture an allow or advance a generation by hand (see the
[media-delivery safety protocol](../overview/architecture/services/README.md)).
After investigating a provider failure, use the registry replay control to reopen failed records.

A completed withhold can still owe its cache purge. Rows in
`copyright_notice_cache_purge_work_items` with no `completed_at` are retried automatically without an
attempt limit, and `last_error_message` holds the latest failure. Fix the cache or CDN fault; no
replay is needed. Cached owner pages can show the image until the row completes.

The copyright action reconciler automatically recovers historical blocked restores once a court or CCB
filing is assessed, fenced against the original counter-notice scope and current placement safety.
Exhausted provider-failed intents are excluded and need explicit operator replay. If a restore remains
blocked, inspect the original facts and lifecycle ledger; do not fabricate a hold binding, replace its
deadline, copy a newer placement revision into the intent, or mark delivery complete.

For a cross-store failure, PostgreSQL remains the legal workflow record. Keep the application
projection fail-closed, replay the idempotent edge-registry publication, invalidate the exact placement
path, and verify both a cached and uncached request before acknowledging delivery. Never change the
PostgreSQL revision merely to make the edge registry match.

## Copyright notice locks

Before an image is proven deliverable and published to the edge, delivery locks (`FOR NO KEY UPDATE`)
every `copyright_notices` row that targets that one placement. Filing a notice takes the same lock, so
a notice cannot be admitted between the authority proof and provider publication, and a withheld
image is never republished by a racing delivery.

The lock set is the notices targeting a single placement: normally none, and one or two once an image
has been reported. A placement with many notices is an edge case (repeated reports of one image), so
the statement is allowed in `postgres-bounded-statements` with a reason instead of a row cap; a cap
would let an unlocked notice slip past the proof.

## Review-target page

The `copyright-review-target-page` job sends one Sentry warning,
`copyright_review_target_breach`, when any of these counts is above zero:

- `waiting_past_target`: notices with a staff-queue item (unreviewed form, appeal, counter-notice,
  court/CCB filing awaiting assessment, active restriction without human review, unreviewed staydown
  match, failed media action or delivery, or compliant assessment not yet restricted) open longer than
  `reviewTargetMinutes`;
- `email_intakes_waiting_past_target`: email intakes on the review queue received longer than
  `reviewTargetMinutes` ago, including `unparsed` ones;
- `missed_escalation`: open deadlines at or past `escalation_at`; and
- `missed_restoration_deadline`: open deadlines at or past `restoration_deadline_at` (these also count
  as missed escalations).

`reviewTargetMinutes` defaults to `0` (unset), which keeps both waiting counts off; set it to the
approved target. Missed deadlines page even while it is unset. The event carries counts and a capped
list of notice or intake ids per count, oldest first, and no claimant, poster, work, or message content. Open
each case or email by id and triage it as in [Queue triage](#queue-triage).

A `failed` or `unparsed` email has no parsed fields, sender, or recommendation: review the original
MIME (unless withheld, see [Quarantined originals](#quarantined-originals)), enter the statutory fields
by hand with a manual-fallback reason, and note that rejecting it queues no reply unless you type an
address. An email stuck `unparsed` for more than a few minutes means the worker keeps failing before it
records a parse, or intake was switched off mid-flight: check the worker's errors. Treat a missed
restoration deadline under [Incident response](#incident-response).

A qualifying court or CCB hold blocks the restore but does not resolve the deadline. A deadline stops
paging while every still-restricted counter-notice target is covered by an unresolved qualifying hold
and no filing on the case is unassessed; it pages again after resolution if restoration is incomplete.

## Copyright email recommendation retention

The recommendation row holds one encrypted output. Staff selection marks that same ciphertext
as evidence and protects it from operational cleanup. On linked intakes, daily cleanup erases
unselected output after the configured AI run window (90 days by default) from completion.
Unlinked intakes erase unselected output with the source. A standalone receipt keeps the
encrypted reviewed recommendation for six calendar years after its latest applicable review,
receipt, delivery, or preservation-release date. An open
hold or another legal dependency can keep it longer. A case keeps the encrypted recommendation
through its six-calendar-year legal clock and any hold that blocks purge. The legal retirement or
purge page erases the ciphertext when that record becomes eligible. Opaque SES receipt identifiers
and digests remain reserved for replay deduplication.

## Copyright case purge

The [retention policy](../requirements/moderation/COPYRIGHT-NOTICES.md) owns the case clock and what
blocks a purge. A hold that takes the case lock first blocks the purge. If the purge takes the lock
first, a hold request waits. If the purge commits, the hold request returns 404 because the case
is gone. The transaction includes every pointer cut, case row deletion, and new object deletion
claim. A rollback preserves the whole case and its objects.

After commit each worker activation removes one page of versions and delete markers from one claimed
object. The same job resumes while more versions or objects remain. It needs
`s3:ListBucketVersions`, `s3:DeleteObjectVersion`, and `s3:DeleteObject` on the copyright evidence
bucket. A failed storage operation keeps the claim for retry, even after the case is gone.

If a preservation request arrives during a purge, set `evidenceRetentionDeletion` to `false`
immediately. The worker checks the switch before committing the case transaction and before each
object deletion page. A page already in progress can still finish. Check whether the case remains
and place a [preservation hold](#dmca-512h-subpoenas) if it does. If the case is gone, tell the
legal owner that deletion has started and keep the pause in place while they review the remaining
objects. Restore the switch once the incident is resolved. Email intakes that were never linked to
a case follow their own retention review.

If a case repeatedly exceeds the transaction deadline, stop manual retries and escalate the case
to the database operator. Check the failed worker's query timing for contention and case size.
Retry after clearing contention. For a case that exceeds the deadline without contention, have the
database operator prepare a targeted purge in a maintenance window that retains the hold checks
and commits object claims with the row deletions. Keep the case intact until that plan is reviewed.

### Intake delivery after source erasure

Erasure retires unsent intake-owned deliveries; they cannot be recovered or replayed afterwards, and
their recorded attempts stay for audit. Erasure that commits across dispatch can still leave an
in-flight message deliverable by SES.

## Data requests from email-only claimants

A claimant who only emailed the designated-agent mailbox has no account, so no self-serve
[account data export](../requirements/users/ACCOUNT-DATA-EXPORT.md#copyright-records) covers them. The
owner handles their GDPR Art. 15 request:

1. Find their email intakes with the retained-intake lookup below and check the claimant contact on
   each case. The review queue is not an inventory: decided intakes leave it.
2. Verify identity by replying to that same address. Release nothing to any other address.
3. Send the records within one month (GDPR Art. 12(3)), applying the redaction rule in
   [copyright records](../requirements/users/ACCOUNT-DATA-EXPORT.md#copyright-records) to anything
   about another party.

### Retained-intake lookup

An operator with trusted database and decryption access runs the read-only
`backend/scripts/lookup-copyright-email-intakes.mts` tool (`--help` for usage) in the target
environment with an existing, unsuspended copyright staff user's ID, entering the requester's address
at the prompt. Keep the output private. Repeat with `next_cursor` as the second argument until it is
null, continuing even when a page has no matches, because the cursor tracks scanned intakes. A failed
invocation provides no complete result: repeat that page. For every `raw_review_candidates` ID,
inspect the original MIME through the staff intake detail and compare its sender header with the
requester's address. Honor malware quarantine; if an original cannot be safely accessed, record the
unresolved gap for the owner rather than treating it as a nonmatch. Do not declare the lookup complete
until every page and candidate is checked. The cursor is bound to the requester address.

## Urgent review

Urgent work has no per-case alert rows. Two mechanisms surface it: queue urgency (see
[Queue triage](#queue-triage)) and the [review-target page](#review-target-page). Do not delete a
delivery intent, deadline, or notice to make either clear; clear the underlying fact through the normal
case workflow.

## Incident response

For a missed human-review target, missed statutory deadline, evidence-integrity mismatch, public
privacy leak, or media-delivery bypass:

1. stop the affected automation without deleting legal records;
2. preserve logs, source evidence, lifecycle events, and current placement revisions;
3. notify the staffed legal/moderation owner and privacy/security owner as applicable;
4. correct the case through append-only assessments, resolutions, or lifecycle events; and
5. verify member projections, origin denial, cached renditions, and affected notifications before
   resuming automation.

Never call the destructive image-deletion path to implement a copyright restriction. Never update or
delete a submission, evidence artifact, assessment, lifecycle event, restriction, deadline, or
action-intent record by hand.

## DMCA §512(h) subpoenas

This procedure routes a subpoena to the owner, who engages a lawyer. It is not legal advice. The owner
decides validity, scope, user notice, and what is produced, on that lawyer's advice. Keep the matter
file, lawyer contacts, and produced copies in the private operations repository.

Under [17 U.S.C. §512(h)](https://www.law.cornell.edu/uscode/text/17/512), a copyright owner can ask a
US district court clerk for a subpoena ordering Vouchington to disclose information sufficient to identify
an alleged infringer, to the extent Vouchington has it.

1. **Intake.** Subpoenas are served on the designated agent, by post or process server or through the
   designated inbox. Record when and how it was served, and send it to the owner and engage a lawyer the
   same day. An emailed subpoena becomes an email intake. Do not approve it (approval admits it as a
   copyright notice) and do not reject it (rejection queues the standard reply to the sender).
   - **Record as legal process.** On the email review page choose **Record as legal process**, enter a
     short reason up to 1,000 characters such as a matter id (never the requester's name or subpoena
     text), and confirm. The reason is stored encrypted and never logged. The intake closes with no
     reply, opens no case, and leaves the queue and the review-target count.
   - **It is final.** A second decision returns `409` and nothing undoes it.
   - **Initial intakes only.** The action is not offered on a reply linked to a case thread. If a
     subpoena arrives that way, ask the owner before deciding it: rejecting it as correspondence sends
     no email but does write a case event.
2. **Validity checks.** Record for the owner and lawyer whether a district court clerk issued and signed
   it; it attaches or follows a notification meeting section 512(c)(3)(A); it attaches the sworn
   declaration that the identity is sought only to protect Title 17 rights; its URLs identify material
   hosted on Vouchington and which case and placements they match; and its return date and format. A missing
   element is for the owner to weigh, not a reason to let the return date pass.
3. **Owner decision.** Nothing is disclosed until the owner approves the scope in writing. The owner
   decides whether to comply, narrow, object, or move to quash. Staff do not tell the requester whether
   an account exists.
4. **User notice.** The product has no channel for notice of legal process. If the owner approves notice
   and no court order forbids it, send it from the operator mailbox before any production and record
   the date in the matter file.
5. **Preservation.** If the owner directs that the account's records be preserved, an administrator
   places a **preservation hold** on the account. This is a different record from the legal holds in
   `copyright_notice_legal_hold_assessments`, which capture only 512(g)(2)(C) court and CCB filings and
   change restoration. Never record a subpoena as a court or CCB filing or a `court_or_ccb_hold`
   submission.
   - **Place and release.** Use the "Legal preservation hold" card in the user admin panel
     (administrators only) with a short matter reference up to 500 characters (never the requester's
     name, subpoena text, or account data). The hold has no duration; the owner decides when it ends and
     an administrator releases it from the same card. One hold is open per account.
   - **Effect.** An open hold makes deletion return the same `409` as a court or CCB hold, without
     revealing which blocker applies. After soft deletion it pauses only the 90-day final purge, not the
     immediate deletion phases or data they already erased. For an account soft-deleted more than 90 days
     ago, act promptly: without a hold it is eligible for the next purge.
   - **Audit.** Placing and releasing write moderator actions visible only to administrators. The
     retained account identity keeps the final release clock after the hold audit row expires. See
     [account deletion](../requirements/users/ACCOUNT-DELETION-DATA-REQUEST.md#deletion-refusals).
   - **Case evidence.** A hold keeps the [case purge](#copyright-case-purge) away from every case
     the held account is party to; an unrelated account's hold does not block it.

   If the owner also directs a copy of the data, an administrator requests an
   [account data export](../requirements/users/ACCOUNT-DATA-EXPORT.md) for the account and saves it to the
   matter file before the link expires. The export omits session IP addresses, so capture any needed from
   `user_sessions`. The account holder cannot see this export.

6. **Records that may exist.** Produce only what the owner approves. Account: export categories plus
   `user_sessions` rows (device name, user agent, last-seen, and the latest login IP only). Copyright
   case: targets with captured placement revisions, the immutable submissions, assessments, restrictions,
   lifecycle events, and correspondence, plus evidence artifacts identified by SHA-256 digest.
7. **Close out.** In the matter file record the requester, service date, validity checks, the owner's
   decision and the lawyer's advice, the notice sent, and what was produced and when. The case record has
   no subpoena event, so don't add one.

## Statements of reasons and decision notices

US copyright decisions persist the exact statement sent to each participant. If counter-notice or
court/CCB submission guidance existed before the decision, disclose AI assistance with the shared
sentence "Automated tools assisted with processing this case." Counter-notice filing receipts are not
decisions and exclude it. Check the private delivery intent state and `sent_at` before treating a notice
as informed; retry a failed notice through the Delivery failures replay. Staff use the private delivery
aggregate; participants see their stored texts under "Notices sent to you". See the
[delivery requirements](../requirements/moderation/COPYRIGHT-NOTICES.md#immutable-decision-statements).

Before enabling intake, supply `COPYRIGHT_INTAKE_ENABLED` to the email delivery worker as well as the
backend. Replay failed staff replies separately from receipts.
