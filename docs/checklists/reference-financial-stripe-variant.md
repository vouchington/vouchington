# Financial (Stripe) variant

Extends the transition matrix in the `job-queues` skill (references/transition-matrix.md).

For Stripe (and any other financial/payment-provider) operation, also fill in:

| Column                        | What it answers                                                                                       |
| ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| Intent owner                  | Who generates and owns the idempotency key before the provider call — the API caller, not the worker. |
| Provider verb                 | POST/create, PATCH/update, GET/read, or DELETE, since Stripe's idempotency support differs per verb.  |
| Logical idempotency key       | The caller-generated key or fingerprint stable across provider retries.                               |
| Provider idempotency key      | The literal key forwarded to Stripe's `Idempotency-Key` request option.                               |
| Receipt/retention horizon     | What durable record proves the attempt happened, and for how long.                                    |
| Replacement/supersession      | What happens when a second, logically different request arrives for the same resource.                |
| Rolling-version compatibility | Whether an old-API/new-worker (or the reverse) pairing during a rolling deploy stays correct.         |
| Concurrent-winner resolution  | How two racing attempts for the same logical operation converge on one outcome.                       |

See [`@modules/stripe`](../overview/architecture/backend/README.md) for the module contract and
the membership Stripe tests for real-boundary idempotency and cancellation-convergence evidence.
