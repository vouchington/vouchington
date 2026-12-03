# Stripe locally

[Back to Dev Environment Reference](README.md#stripe-local)

Local Stripe checkout uses Stripe sandbox mode. Staging and production receive Stripe events through EventBridge and SQS with no HTTP webhook route. Locally, `pnpm run stripe:listen` reads Stripe CLI JSON events and calls `ingestStripeEvent()` directly.

## Prerequisites

1. Put your Stripe sandbox test key (`STRIPE_SECRET_KEY`) in `~/voucha.env`.
2. Run `./dev/initialize web`, then start the stack with `./dev/servers`.
3. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and run `stripe login` once. The listener passes `STRIPE_SECRET_KEY` to the CLI as `STRIPE_API_KEY`, so it always listens on the same sandbox checkout uses; it refuses to start without that key or with a live key.

## Dynamic Config flags

All three settings below must be enabled. Without all three, purchase buttons stay hidden or checkout fails with "New purchases for this provider are disabled".

1. Sign in as a developer using `pnpm run login-as -- qa-developer@voucha.ai --role developer`.
2. Open `/admin/dynamic-config`.
3. Enable all three flags:
   - `feature-flags.memberships`
   - `feature-flags.membershipStripeBilling`
   - `membership-billing.stripe_enabled`

## Receiving events locally

Run the local event receiver alongside `./dev/servers`:

```bash
pnpm run stripe:listen
```

The script spawns `stripe listen --format JSON` and persists each event through `ingestStripeEvent()`, which deduplicates on `stripe_event_id` and enqueues membership processing. It refuses to run against staging, production, or a non-local PostgreSQL read or write target.

If ingestion fails, keep the listener running and resend the logged event ID using the same sandbox key as checkout. Replace `evt_...` with the ID from the listener log.

```bash
source ~/voucha.env
STRIPE_API_KEY="${STRIPE_SECRET_KEY:?Load your sandbox key}" stripe events resend evt_...
```

## Test checkout and activation

1. Wait for Stripe CLI to print `Ready!`.
2. Open `/plans` on `https://localhost:$WORKER_PORT` and start a Plus or Pro checkout.
3. Complete Stripe sandbox checkout with test card `4242 4242 4242 4242`, any future expiry date, and any 3-digit CVC.
4. Activation happens when `invoice.paid` arrives through `pnpm run stripe:listen` and the `memberships` worker processes the job.
5. Check `/my/membership` to confirm the active membership and billing portal button.
