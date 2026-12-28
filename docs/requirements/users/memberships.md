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

Each provider has a `membership-billing` switch, off by default. Turning a store off only stops new
purchases: purchase intents, the verification a client asks for and, for Microsoft, service tickets.
Purchases already on record are still kept up to date. Notification webhooks accept either way,
because stores stop retrying after a bounded time and a refund or renewal would be lost; a stored
notification is applied, so a refund or revocation removes access while the switch is off, and one
whose processing job is lost is recovered. Google's signing keys are
refreshed, since its webhook needs them. Microsoft Store source recovery and Google Play
active-source and acknowledgement recovery run too, in a deployment that holds that store's service
credentials; without them those sweeps do nothing. Turning a store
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
also returns 409. The intent retains up to 1,024 resume keys. At that limit a fresh resume
returns 409 without closing the Checkout or forgetting earlier keys. Existing keys and
switches to another product still work. The keys are deleted with the intent.

A Checkout whose creation failed is retried for the same product; a different one is refused until
the window ends, because Stripe may hold a session we have no id for. Store purchases keep one start
per window.

A Checkout session stays payable after its window ends, so a member can still pay twice. The second subscription is cancelled and its payments refunded in full
through the same reversal cases as an overlapping purchase, while Stripe reports the kept one as
active or trialing.

Three cases leave a member billed for two subscriptions: a second one beside a kept subscription
that is failing at Stripe (`past_due`, `paused`), a second one created outside a Vouchington
Checkout, and a second one that replaces an `unpaid` subscription or an ended paused period, which
no longer counts as the member's current membership. Each raises its own
`stripe_subscription_left_billing` issue in Sentry, once, with both subscription ids and the reason.
It carries no member data. An operator finds the member in Stripe from either id and decides which
subscription to cancel or refund there. With `kept-subscription-replaced`, the membership is now on
the second subscription and the earlier one is the one left over.

Once a second Checkout subscription is cancelled and its refunds are requested, the member gets one
in-app notification (and a push, where they have push on) saying so and naming the membership they
keep. It links to `/my/membership`. No notification is sent if any overlapping invoice is left for
staff review, if none gets a reversal case, or if the account is deleted. No email is sent. Other
overlap reversals send nothing, because they refund only the overlapping periods.

## Contents

- <a id="refunds-renewal-notifications-admin-grants-feature-flag-and-agent-prompt-slots"></a>[Refunds, Renewal Notifications, Admin Grants, Feature Flag, and Agent Prompt Slots](reference-memberships-refunds.md)
