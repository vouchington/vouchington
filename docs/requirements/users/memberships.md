# Memberships

Memberships provide tiered access plans from one server-owned entitlement authority. Plans, limits,
and statuses are read from code and configuration.

## Administrative history

Membership history is an administrator-only audit read.

## Native billing decision

Web Stripe remains the production billing path. Native clients may read membership status and the
plan catalog for presentation, but must not treat Stripe Checkout as a native purchase path.
Native subscription screens are presentation-only until each store billing implementation and the
backend entitlement reconciliation are ready: native plan UI exposes no raw Stripe price ids,
Stripe Checkout or portal links, store purchase buttons, receipt validation, or cancellation and
refund actions. Swift owns iOS/iPadOS presentation and .NET MAUI owns Windows presentation.

iOS and macOS share canonical plans. Each App Store listing has its own bundle and provider
product. The iOS context uses `APPLE_APP_STORE_APPLICATION_ID` and `APPLE_APP_STORE_APP_ID`.
An optional second listing uses `APPLE_MACOS_APP_STORE_APPLICATION_ID` and its own numeric
`APPLE_MACOS_APP_STORE_APP_ID` in production. Configuration alone never enables purchases.

When both bundles are configured, Apple callers must send the catalog's `application_id` on
purchase intents and verification submissions, including restores. Match the installed bundle
before submitting. The server rejects unknown selections and conflicting retries. With one
configured bundle the selector may be omitted. Notifications must verify against a configured
bundle, including the nested transaction, before the server records evidence.

Each provider has a `membership-billing` switch, off by default. Turning a store off only stops new
purchases: purchase intents, the verification a client asks for and, for Microsoft, service tickets.
Existing purchases continue to receive updates while the store is off. Notification webhooks accept either way,
because stores stop retrying after a bounded time and a refund or renewal would be lost; a stored
notification is applied, so a refund or revocation removes access while the switch is off, and one
whose processing job is lost is recovered. Google's signing keys are
refreshed, since its webhook needs them. Microsoft Store source recovery and Google Play
active-source and acknowledgement recovery run too, in a deployment that holds that store's service
credentials. Without them those sweeps do nothing.

Google Play and Microsoft Store each scan up to 500 attached direct purchases per
source recovery job by default. Both use the provider derived from the source’s
lineage and scan in purchase ID order. Skipped purchases count toward the limit,
even on a page with no eligible purchases. Each sweep stops at the last purchase
recorded when it began. If the memberships queue exceeds its depth limit, both
stores leave the cursor unchanged and queue no work for that page. The next
hourly run resumes there once the queue is back within the limit.
Both stores queue the next page immediately after a
successful checkpoint. Google Play can therefore recheck every eligible purchase
in an hour if workers keep up. The shared verification concurrency limit controls
simultaneous calls, with no fixed hourly request budget.

The hourly Microsoft sweep stops both key renewal and source verification as soon as
an account is soft-deleted. For other accounts it follows each purchase through its
paid-through date and for 90 days afterward. Operators can set
`memberships-work-config.microsoft_store_recovery_days` from 30 to 365 days. The minimum
allows one full key lifetime for late changes. An active purchase with no paid-through
date stays eligible. For an ended purchase missing that date, the window starts at
expiration or cancellation. Queued work checks eligibility again before renewal and
before admitting verification.

The sweep renews both Store ID keys when either has ten days or less
left. It stores the pair together only after checking both keys. A failed request leaves
the previous keys in place for refund and renewal checks. A confirmed key rejection
stops the sweep for that pair. Operators can find affected rows in
`membership_microsoft_store_credentials` where `rejected_key_lookup_sha256` matches
either current key digest. Expired or rejected keys need fresh client evidence, which
cannot be submitted while the store is off.

Turning a store
switch on also makes the overlap reversal below live for that store.

## Overlapping paid memberships

A Stripe membership purchase that overlaps entitlement from a winning Apple App Store, Google
Play, Microsoft Store, or family membership is ineligible for the overlapping period. The Stripe
purchase is cancelled and its qualifying payments are automatically refunded. The total refund
cap is the qualifying amount multiplied by the fraction of the Stripe purchase period that
overlaps the winning membership, rounded down to integer currency minor units:
`floor(qualifying amount × (period end − max(collision time, period start)) / (period end − period start))`.
If the user already had coverage when the Stripe purchase began, the cap is the full qualifying
amount. A zero-length purchase period also uses the full qualifying amount. This applies whether
the Stripe purchase is rejected because another source already wins or another source later wins
coverage during an existing Stripe purchase period.

Winning provider projections persist pending Stripe collision facts in the same transaction as
entitlement changes. Stripe invoice discovery and financial reconciliation run independently, so
an unavailable payment provider cannot roll back native or family access. Bounded recovery
re-admits pending work after a lost queue admission or exhausted retry. Captured source and binding
identities remain valid financial references after account deletion; they do not authorize access.

## Duplicate Stripe checkouts

A member holds one Stripe subscription. Purchase starts are limited to one open intent per member in
each 30-minute launch window. A member who leaves Checkout and subscribes again inside the window is
not refused:

| They choose         | Outcome                                                                         |
| ------------------- | ------------------------------------------------------------------------------- |
| The same product    | They return to the Checkout they left                                           |
| A different product | The Checkout they left is expired at Stripe, then a new one opens               |
| Either, once paid   | Refused with 409; Stripe is asked first, because it knows before our records do |

A start for a product or checkout price taken off sale returns 400, even if the member
already has an open intent or Stripe failed to create the Checkout.

The creating key and each accepted resume key identify the same intent for that member.
Retrying a resume key after the launch window returns the original intent. After a switch
it returns 409 and leaves the newer Checkout payable. Reusing the key for another product
also returns 409. Resume keys are deleted with their intent.

A Checkout whose creation failed is retried for the same product; a different one is refused until
the window ends, because Stripe may hold a session we have no id for. Store purchases keep one start
per window.

A Checkout session stays payable after its window ends, so a member can still pay twice. The second subscription is cancelled and its payments refunded in full
through the same reversal cases as an overlapping purchase, while Stripe reports the kept one as
active or trialing.

A second subscription can keep billing when the first is failing or the purchase happened outside
Checkout. If Stripe cannot find the current subscription (`kept-subscription-missing`), we keep
the membership unchanged and report the second subscription once for staff review, whether or
not it came through Checkout. We neither wait for a cancellation nor automatically cancel
or refund either subscription.

Sentry reports `stripe_subscription_left_billing` with both subscription ids and no member data.
After an unpaid subscription or an ended pause, `kept-subscription-replaced` means the second
subscription took over. With `second-subscription-not-entitling`, the second subscription was
incomplete, paused or unpaid when observed. It may become active later without a new alert.
Verify current access and payment history for both ids before cancelling or refunding anything.
The retention job removes report records after 400 days by default (minimum 365 days).
A subscription still billing after cleanup can trigger another report.

Once a second Checkout subscription is cancelled and its refunds are requested, the member gets one
in-app notification (and a push, where they have push on) saying so and naming the membership they
keep. It links to `/my/membership`. No notification is sent if any overlapping invoice is left for
staff review, if none gets a reversal case, or if the account is deleted. No email is sent. Other
overlap reversals send nothing, because they refund only the overlapping periods.

## Contents

- <a id="refunds-renewal-notifications-admin-grants-feature-flag-and-agent-prompt-slots"></a>[Refunds, Renewal Notifications, Admin Grants, Feature Flag, and Agent Prompt Slots](reference-memberships-refunds.md)
