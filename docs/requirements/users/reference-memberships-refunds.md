# Memberships reference

[Back to Memberships](memberships.md)

## Refunds

Administrators can issue Stripe refunds against a member's most recent paid invoice charges.

### Modes

- **Goodwill**: Money is refunded, subscription and access are kept.
- **Revoke**: Money is refunded and the subscription is immediately cancelled (access revoked).

### Who can refund

`administrator` role.

### Event reconciliation

The `charge.refunded` event records each Stripe `Refund` object in `membership_refunds` as accounting-only (source `stripe_dashboard`, `has_revoked_access = false`). It never revokes access because intent cannot be inferred from an event.

Stripe refunds follow the subscription binding at the time of the charge. Refund attribution stays with that binding while it is open and through the seven-year fiscal audit window after release, so a delayed refund can still reach the original membership after the subscription is rebound or its audit history expires.

### Idempotency

- Exact replays reuse the same operation. A missing Stripe create reply schedules durable reconciliation; after a grace period it first scans Stripe refund metadata before another create can occur. The API reports that state as `202` with a retry hint rather than risking a duplicate refund.
- Admin clients generate and retain one UUID idempotency token for the exact normalized request. A changed request conflicts; an exact replay reuses the original membership context, refund receipt, cancellation state, and audit identity even when a newer membership exists.
- Immediate subscription cancellation is convergence-based rather than provider-idempotent because Stripe's DELETE endpoint accepts no idempotency option. After any DELETE failure, the Stripe boundary retrieves that exact subscription; only an observed terminal `canceled` state permits local membership cancellation and refund access revocation without waiting for an event. Any other status or retrieval failure preserves the original DELETE error and leaves cancellation pending.
- Receiptless replays use the durable operation's original membership context. They never select a newer membership, issue a second Stripe refund, or repeat a terminal subscription DELETE/audit change.

### Refunds that keep failing

An open administrator refund blocks account purge. Normally reconciliation retries without a
limit. After `membershipWorkConfig.refund_reconciliation_alert_attempts`, each further failure
emits the CloudWatch metric `Voucha/Memberships` `StuckAdministratorRefunds` with the operation id.

If Stripe rejects the amount with `amount_too_large` or `charge_already_refunded`, reconciliation
stops immediately. The request and exact replays return `409` `MEMBERSHIP_REFUND_STOPPED` without
a retry hint. An administrator must check the payment in Stripe, settle it and close the operation.
Only a single confirmed dispatch with no earlier unknown outcome frees the issuance slot.

The stop emits one immediate alert regardless of attempt count. A crash after commit and before
log delivery can lose that metric. This is acceptable while no alarm consumes it. The durable stop
still blocks purge and appears on the member’s admin page and on request replay. Before relying on
this metric for paging, persist alert delivery work atomically with the stop.

`GET /api/v1/memberships/me` reports the whole operation as `pending` in
`pending.financial_operations` until success or closure, including while awaiting manual resolution.

The member’s admin refund panel reads up to 50 open operations from `refundable-charges`, stopped
ones first. If charge lookup fails, the response includes the open operations, empty `charges`
and `charges_error_code` set to `REFUND_CHARGES_UNAVAILABLE`. The panel offers a retry.
If the entire reload fails after closure, the panel retains the other open operations for that member.
Each shows the amount and request time. If a requested cancellation remains
unconfirmed, the form warns that closing drops it and billing may continue. Cancel in Stripe first.
The warning allows the administrator to proceed.

When the money has been settled some other way, an administrator who can refund closes the
operation with `POST /api/v1/memberships/refund-operations/:operationId/resolution` and a reason:
`refunded_outside_app`, `lost_dispute` or `paid_by_other_means`. Closing stops the retries, calls no
provider, lifts the purge block and records the administrator and reason in the membership history.

- The close answers `409` while an attempt holds the operation. An attempt releases it when it
  records its outcome; one that crashed holds it for up to five minutes.
- A subscription cancellation requested with the refund is dropped. The history note says it was not
  confirmed, so cancel the subscription in Stripe first.
- Replaying the original refund request afterwards answers `409` `MEMBERSHIP_REFUND_CLOSED`, whether
  the refund itself or its cancellation was left undone.
- A closed operation is deleted by fiscal retention on the same schedule as a settled one.
- A run starts a Stripe refund only while its lease outlasts the longest that call can take, retries
  included, so the refund request has ended before the operation can be closed.

### Partial refunds and multiple refunds of the same charge

Each `membership_refunds` row represents one Stripe `Refund` object and stores that refund's own
integer minor-unit amount and currency (not a cumulative amount). Partial refunds are supported; an
admin can refund the same charge multiple times up to the remaining refundable amount.

Local refund issuance has a shared admission boundary for administrator requests and automatic
purchase reversals. Canonical charge identity prevents a payment-intent alias from receiving a
separate allowance. The business attempt is committed before Stripe is called so an unknown
provider outcome remains replayable without admitting another refund accidentally.

External Stripe refunds are accounting facts and are always recorded, even after local issuance
has reached its allowance. Remaining refundable money therefore comes from the exact indexed
charge ledger sum, without truncating receipts to the local issuance allowance.

## Renewal Notifications

A daily cron job checks provider-backed, automatically renewing sources approaching
renewal. The purchased price comes from the source's immutable verified provider observation, not
from whichever catalog mapping was written most recently. It is compared with the authoritative
next-renewal price, product, currency, and effective time in that same immutable observation. Admin
grants, family access, and provider sources without complete verified renewal facts are excluded. Matching users are enqueued for a
transactional email that shows the current price, new price, renewal date, and
membership-management link. It carries no marketing unsubscribe headers; see
[Email Classification](../platform/email-classification.md).

Delivery uses a claim-and-commit lifecycle per membership and full renewal snapshot identity.
Fresh claims suppress concurrent sends, claims left unsent for one hour become retryable, and a
renewal price is marked notified only after SES accepts the email. Cancellation or source replacement
before the delivery attempt makes the queued observation ineligible; acceptance already recorded by
SES remains a historical delivery fact even if the membership changes immediately afterward.

## Admin Grants

Administrators can grant memberships without Stripe billing. Admin grants:

- Have an explicit, bounded duration
- Activate immediately if the user has no active membership
- Return HTTP 409 (`MEMBERSHIP_GRANT_CONFLICT`) without creating a grant if the user already has an active membership. For a staff grant, the response includes the grant ID so staff can revoke it or wait for expiry. For a paid subscription, staff must wait until it ends.
- Family coverage does not pause a staff grant’s clock. If coverage lapses while the grant still has time left, a new grant returns HTTP 409 (`MEMBERSHIP_GRANT_CONFLICT`) and leaves the old grant intact. Staff can revoke the covered grant to forfeit its unused time and issue a new one, or wait for it to expire.
- Keep their unused time when a paid plan pauses them. The remaining time resumes when paid access ends.
- Record each activation and revocation in the audit log
- Do not require a Stripe subscription

## Feature Flag

The `memberships` feature flag, together with `membershipStripeBilling`, controls only whether the web plans page shows Stripe purchase controls. Membership pages and API routes stay available whatever the flag values, because [feature flags](../../overview/architecture/feature-flags.md) gate frontend visibility and never an API endpoint.

## Agent Prompt Slots

Paid members can allocate LLM agent prompts within communities they moderate. Each allocated prompt consumes one slot from the creator's personal slot pool.

Slot limits are **per user across all communities** (not per community). A Plus member can allocate a limited number of prompts across all the communities they moderate.

Draft creation has a separate per-creator, per-community capacity so unallocated prompts cannot
grow without bound. Deleted prompts free that capacity. Moderators browse older prompts through
cursor pages; the slot summary continues to cover their allocations across every community.

- Slots are consumed when a prompt is allocated
- Slots are freed when a prompt is deallocated or when the moderator is removed from a community
- Removing a moderator deactivates and frees all of their allocated prompts in that community

A downgrade leaves existing allocations in place: the oldest eligible prompts
remain active up to the lower plan limit, and another allocation is rejected until the count drops
below that limit. Upgrading reveals retained allocations again.
