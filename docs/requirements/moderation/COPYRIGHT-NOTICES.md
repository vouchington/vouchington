# Copyright Notice Lifecycle

Copyright notices are legal cases, not `MODERATION_POLICY` reports. They may refer to content that
is otherwise allowed by platform policy, and an ordinary moderation appeal does not become a US
statutory counter-notice. The copyright domain therefore owns its records and deadlines while
reusing staff authorization, notifications, modlog, and approved-correspondence patterns.

New claimant intake is disabled by default (`COPYRIGHT_INTAKE_ENABLED`). Disabling intake must never
hide accepted complaints or interrupt an existing case's review, appeal, counter-notice, court or
CCB filing, correction, withdrawal, redress, hold, delivery, enforcement, or restoration
obligations. The runbook owns the activation procedure.

## Ownership boundaries

- `@services/copyright-notices` owns case creation, immutable submissions and evidence metadata,
  compliance assessments, human review, public projection, deadlines, holds, and restoration intents.
- Intake routes and workers authenticate or verify CAPTCHA/attestation, encrypt private fields,
  and call the domain service. No caller updates copyright tables directly.
- The media placement service owns the current placement revision, reversible delivery state, and
  non-copyright blockers such as deletion, replacement, safety action, or court order.
- Staff moderation surfaces own human review, corrections, appeals, correspondence approval, and
  legal escalation.
- A delivery worker can never decide that a counter-notice is compliant or that a hold is
  qualifying.

Inbound emails are parsed and matched directly against sent case mail: parsing commits on the intake
record first, then reply matching compares `In-Reply-To` and `References` headers against
outbound case messages that have already been sent (`amazon_ses_message_id` on sent email
delivery items). An unmatched or ambiguous reply stays unlinked for staff review and manual
association; staff manual-fallback promotion waits for parsing to finish, including a failed
parse. The retained SES replay key on the intake row prevents erased private evidence from
being admitted again on replay.

## Current screening authority

AI screening of a structured form is advisory unless a current, completed clear result, a compliant
assessment, and complete statutory fields all exist. Starting a new screening immediately blocks new
automated assessments and restriction admission. Advisory guidance is labelled "AI guidance — not a
decision", is never read by a workflow predicate, and never sees claimant contact details or
signature text. Re-screening never lifts an existing takedown.

## Moderator-first launch

Automatic provisional withholding is off until the owner decides otherwise and operators have set
every claimant abuse gate. While off, a clear screen creates no restriction: the intake waits in the
staff queue and a moderator's acceptance records the human assessment. Turning the switch on does
not release a backlog, because automation acts only on submissions received after the audited
change. Claimant misuse (withdrawn, rejected, or reversed notices) is recorded as evidence for DSA
Article 23 and 17 U.S.C. 512(f), but nothing acts on it automatically; a suspension is a moderator
decision. A suspended claimant's still-unreviewed automatic restrictions are reversed.

Staff sees those outcomes as counts within a bounded latest-notice window for one claimant. The
staff-only REST and legal MCP reads use the same claimant-scoped opaque cursor to open the next
window; each window reports its own counts and notice count rather than cumulative totals. This
keeps a claimant's full history inspectable without making each queue page scan that history.
Original receipt times show the span of each count-based window, so staff can distinguish a burst
of notices from activity spread over a longer period. These spans can overlap when a notice is
ingested late; they do not imply fixed calendar periods or cumulative evidence.

## Immutable decision statements

Restrictions record a statement when imposed, when a person first confirms or reverses an
automatic decision, and when the restriction ends. The statement never treats pending edge delivery
as proof that an image is visible. Statements exclude contact details, signatures, private
evidence, and staff rationale. When a notice discloses automated assistance it uses the one shared
sentence from the statement-of-reasons builder. A moderator deleting an automatic decision does not
turn it into a human decision.

## Placement enforcement boundary

Hosted images are addressed by a durable image-placement identity with a monotonic revision.
Action workers re-read the authoritative placement, binding, revision, legal blockers, and
restriction state before applying an intent. Ordinary transactions lock only rows they write;
concurrent last-ground restoration uses serialization conflict detection rather than legal-context
read locks. Withholding one placement never
deletes the source image or blocks another placement that uses it. Legal references retain the
binding but retained identity alone never grants delivery. Application controls alone cannot
revoke a warm CDN response, so complete enforcement also needs the edge registry and cache
invalidation described in
[media-delivery safety](../../overview/architecture/services/README.md);
intake stays off until those controls are verified. Image-similarity candidates are advisory and
never expand a notice or apply a restriction.

### Private audio and video

With `privateMediaUploads` enabled, staff approving a copyright email may identify a completed
audio or video upload by its ID. Staff use the `media-upload` surface and `media_upload_id`.
The service resolves the current placement revision. The public form still requires a visible
image placement. Media on external sites and links stays at its source.

Each upload has one private placement. Its decision covers the original at `uploads/<id>` and
every key under `derived/<id>/`, including mobile audio, video renditions and posters created
after withholding. Delivery reads the current decision from the primary database. It also
requires an active owner and a completed upload. A restore cannot revive deleted bytes or
override another active restriction. This check does not grant viewer access.
With the flag on, a withheld completed upload returns HTTP 404 to its owner on both
`GET /api/v1/media/:id` and a repeat `POST /api/v1/media/:id/completions`. Both routes
check the current decision on the primary so replica lag cannot expose a stale allow.

The uploader receives notices and can counter. Case retention and legal holds use the retained
uploader identity even after account erasure. A moderator-confirmed restriction registers the
original SHA-256 digest. The exact-copy worker scans previously completed uploads in bounded pages
using the digest and upload ID index. Later uploads are checked at completion. Each matching upload
other than the restricted original creates one staff review item per confirmed restriction, even
when the worker retries or sees a copy already flagged at completion.
Altered copies of audio and video are not detected. Lifting the restriction clears the entry
and its matches.

### Surface targets and parties

A notice can target a post image, avatar, profile-link image, topic logo or hero, or community
profile or banner image. Who is told, who may respond, and who earns a repeat-infringer incident
depends on who set the image, recorded at activation time so a later role change cannot rewrite it:

| Target                            | Restriction notice and right to respond                 | Informational notice                                                    | Incident after human confirmation         | Retention party |
| --------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------- | --------------- |
| Post image                        | Post author                                             | None                                                                    | Post author                               | Post author     |
| Avatar or profile-link image      | Profile owner, including an administrator               | None                                                                    | Profile owner, including an administrator | Profile owner   |
| Community profile or banner image | Recorded setter, unless a site administrator or unknown | Other live community owners; all live owners when the binder is unknown | Recorded non-administrator setter         | Recorded setter |
| Topic logo or hero                | None                                                    | None                                                                    | None                                      | None            |

An administrator-set community image is provider content, and topic images have no subscriber
counter-notice flow. Deleting or erasing a setter neither restores the image nor cancels a
counter-notice filed first. An administrator may lift a restriction with no live responding account
only with a written rationale.

## State is derived

There is no mutable `status` column. State derives from immutable facts and one-way timestamps, so
parsing or moderation can never rewrite receipt history. Every automatic provisional restriction
must receive its own recorded `confirm` or `reverse` decision from an identified staff user; it
cannot become final because no appeal arrived. Each restriction is independent: reversing one does
not override another copyright case, a safety restriction, deletion, replacement, or a court order.

## US counter-notice timing

A substantially compliant US counter-notice starts its clock at the immutable receipt time of the
submission found compliant, not at parsing, assessment, approval, or forwarding. The schedule uses
the US federal business calendar in `America/New_York`: restoration is earliest at the start of
business day 10 and escalates at business day 14 (17 USC 512(g)). The forwarding correspondence
sends the claimant the canonical counter-notice case-privately. Missing the deadline is an overdue
incident and urgent escalation, not a reason to keep eligible material down. A restore intent is
not delivery authorization: the media worker rechecks every durable blocker.

## Court and CCB holds

A proceeding blocks restoration only when the designated agent received it before restoration and
staff recorded that it came from the notifier or their agent (17 USC 512(g)(2)(C)), was commenced
rather than threatened, identifies the same material, and (for the CCB) is a qualifying claim under
17 USC 1507(d). Until staff assess a filing it blocks every target; afterwards only the targets it
names. Admission retains the filing itself as immutable restriction authority and withholds the
actual placement and stages its registry denial in the same transaction. Edge publication follows
commit through the existing delivery worker and recovery path, so provider failures leave durable
denial work without holding the filing transaction open. It never invents a compliant notice assessment.
The restriction and its initial decision notice remain visible to staff while qualification is
pending, without offering an ordinary notice-assessment confirmation or reversal.

A nonqualifying assessment or final hold resolution releases only the filing ground. Restoration
uses the current placement revision, including a placement removed and later reattached, and waits
for every overlapping unassessed filing, qualifying hold, and ordinary notice ground to clear.
Court admission and restoration acquire the case row lock (`copyright_notices` `FOR UPDATE`)
before writing work items or placement effects, and restoration recovery uses serialization
conflict detection on top of that lock. Authority and lease
conditions are read again after a wait. A restriction-ending transaction locks affected placements
in identity order before ending its own ground, then reads remaining grounds in a fresh statement.
That check-then-act lock is retained even when another ground keeps availability unchanged; only a
real availability change advances the placement revision. Court admission shares that placement order
while staging current-revision denials.
Concurrent unavailable restorations cannot remove their final grounds while leaving a stranded
withholding flag. Real conditional-state and uniqueness conflicts remain conflicts without an automatic retry.

A hold resolution is an immutable record, never an edit of the filing. Resolving a hold does
not bypass the counter-notice deadline or the human reversal requirement.

## Jurisdiction and public meaning

US timing does not govern EU or UK cases. The US form and email intake accept `us_dmca`; EU and UK
intake stay unavailable until an operator records a jurisdiction approval, and never before the
staff territorial screen ships. Withdrawing approval stops only new intake; a received notice
remains decidable. EU and UK decisions are human: a statement of reasons or review exists only when
an identified staff user supplies it, with a required public explanation kept separate from the
internal rationale. A member-visible case records an allegation and, where applicable, a
provisional restriction or reviewed outcome. It never describes the claimant as the proven owner or
the poster as an infringer.

EU complaints and out-of-court dispute settlement follow DSA Articles 20 and 21; each party has one
complaint per decision, and the six-month window starts at that party's earliest sent decision
notice. New complaints and settlement referrals are switched off at launch (`copyright.euRedress`,
[runbook](../../runbooks/copyright-notices.md#eu-complaints-and-dispute-settlement)). UK has no participant redress route. Transparency reporting and the Article 24(5) statement
database are independently switchable and carry no personal data or statement text.

An EU transparency report is stored once, a full day after its period closes, and never changes.
Facts count by when Vouchington recorded them, not by the email arrival date, so a late-admitted fact
cannot be backdated into a published period; it counts in the period it was recorded in.

## Staydown matching

Exact copies of an image under a moderator-confirmed restriction still in force always alert staff
in that case, regardless of `copyright.staydownMatching`. This covers copies uploaded before
confirmation (via bounded post-commit backfill) and copies uploaded or attached after confirmation.
At most one alert is created per confirmed image, image record, and uploader: a reviewed alert is
never reopened by a retry, and a later post reusing the same image after staff reviewed the alert
does not raise another. An automated provisional withholding never registers an entry.

Similar-looking (perceptual) matching stays behind `copyright.staydownMatching`, which ships
switched off. DSM Directive Article 17(4)(b)-(c) obliges only an online content-sharing service
provider to keep confirmed-infringing works down, and whether Vouchington is one is a legal
question the owner decides.

Neither exact nor perceptual matching ever blocks, hides, or delays an upload or post, because
Article 17(7) and CJEU C-401/19 forbid preventing lawful uses such as quotation, criticism, review,
caricature, parody, and pastiche, and an image match cannot tell those from infringement. A match
only creates a staff review item. The registry holds only assets a moderator confirmed; lifting the
restriction removes the entry and its alerts. National variants such as the German UrhDaG are out
of scope.

## Repeat-infringer incidents

A human `confirm` on a US restriction, or a staff-confirmed EU/UK `restrict`, creates one incident
for the live account in the target's strike set. Every authorized reversal is terminal and
dominates confirmation. A restoration under the counter-notice process is procedural, not a finding
that the restriction was wrong, but it does end the incident. Further operative incidents open a
staff review that never suspends or deletes the account by itself; restricting or terminating
requires an administrator. An operative incident does not block account deletion: incidents stay
linked to the retained account identity as the minimal 17 USC 512(i) record. Account deletion is
refused while an unresolved qualifying court or CCB hold, or an administrator-placed legal-process
preservation hold, applies (see [account deletion](../users/ACCOUNT-DELETION-DATA-REQUEST.md#deletion-refusals)).

## Data export

The account data export (GDPR Art. 15, CCPA right to know) includes the account's copyright records
under a deliberately conservative redaction rule, so the export reveals nothing new. The account's
own filings are exported in full. For a case the account is party to from the other side, the
export uses only the participant projection a non-staff member already sees. It never includes the
other party's legal name, address, email, phone, or signature, nor moderator rationale, internal
notes, agent recommendations, reviewer identities, or raw email. Delivery and outbox rows are
transport, not user records. A case erased by [retention](#evidence-retention) never fails the
export. See [account data export](../users/ACCOUNT-DATA-EXPORT.md#copyright-records).

## Evidence retention

The daily operational cleanup expires unused guest capabilities. Form screening retries replace the
attempt on the current execution record, which is removed with its case. Action and delivery work
items keep the attempt count and latest failure details. Appeal and counter-notice retry keys are
stored only as digests. Exact replay remains available while the case exists.

Each inbound email has one intake record. A reply can link automatically when its headers match
mail sent for an existing case. Staff can link a reply without a match from the email queue.

After the inactivity window, an unlinked intake's erasure marker blocks processing and replay.
The intake clears its private parse and attachment data in the same update. Bounded cleanup
then removes any exclusive evidence object. The unique SES replay identity stays on the intake.

A standalone unlinked intake keeps its final review decision, reviewer, time, and encrypted
explanation for six years from its most recent receipt, review, delivery, or hold release.
Pending delivery, private evidence still awaiting erasure, or an active preservation hold
blocks retirement. Dependent attempted rationales retire first. Retirement clears the remaining
review fields in place and keeps the intake row with its SES replay key and erasure marker. It
also deletes standalone review history for the retired intake.

Staff can place a hold while a standalone final review exists, including after private evidence
erasure. Hold placement and retirement serialize on the intake row. A release targets the id of
the hold that was placed, and starts a new six-year window.

Final case and redress outcomes remain on their owners while those owners exist. The six-year policy includes EU and UK lifecycle and staff-review history and
records advisor review with owner approval.
The case purge removes detailed lifecycle, assessment, recommendation, and review history with
the case. While a restriction, incident, or hold keeps the case active, its detailed history and
encrypted staff rationales remain available. Assessments and territorial decisions carry their
published IDs on the history records. Form intakes have a required case foreign key.

Separate monthly jobs retire eligible case-free delivery replay history and completed repeat-infringer
reviews after six years. Each job advances in bounded pages past preserved rows. A current account
decision, MCP audit rationale, or active account hold keeps the full repeat-infringer review.
An unresolved review remains available while it is open.

GDPR and UK GDPR need real deletion or anonymisation when the legal period ends. The US side must
keep records while repeat-infringer review, restoration, limitation, or litigation work remains.
The approved case clock retains each jurisdiction for six calendar years after its latest legal
activity, including the final decision's complaint window. A new legal fact or hold release advances
that clock. A monthly job checks the parties and case under lock. It deletes case records in child-first
order and commits claims for evidence objects whose last references it removes. It deletes the
claimed object versions after that commit. A failed deletion leaves its claim available for retry.

- Staff may preserve a case for overlapping written litigation threats or court and regulator
  requests. Hold placement waits for an active purge on the same case. A hold that wins the lock keeps the
  case and its objects. Once the case purge commits, the case is gone and object deletion can finish.
- A party account's hold release and final deletion extend the case clock even after the account's
  shorter audit history has expired. The retained account identity carries these dates without
  granting access to the deleted account.
- Open queue work, a deadline, active restriction, operative incident, pending delivery, live guest
  capability, unresolved complaint or dispute, pending thread-linked reply, or preservation hold
  prevents case purge. Frozen statutory reports keep their published nonpersonal figures.
- The job keeps the initial replay anchors until the atomic case deletion. An identical application
  request still replays its original result while the case exists and can start a new case after
  purge. The erased intake row retains its SES key so a replay cannot recreate the email.
- A deadline bounds the single transaction. A rollback leaves the case and evidence intact, and a
  retry rechecks holds and eligibility from the beginning. After commit, retries resume the claimed
  object deletions. See the [runbook](../../runbooks/copyright-notices.md#copyright-case-purge) for
  the evidence deletion pause and recovery steps.

## Activation gates

Before accepting live notices the operator must register and publish the actual US designated
agent, appoint any required EU/UK representatives, approve retention and repeat-infringer policies,
staff the response targets, and provision a versioned encrypted evidence bucket with least-privilege
mail and worker access. Placeholder addresses, credentials, or registration claims are forbidden.
Do not claim a designated agent is active before it is. See the
[copyright operations runbook](../../runbooks/copyright-notices.md).
