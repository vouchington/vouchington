/**
 * stripe-listen - local Stripe event receiver
 *
 * Spawns `stripe listen --format JSON` and forwards each parsed Stripe event into
 * `ingestStripeEvent()`, matching production's EventBridge -> SQS -> `ingestStripeEvent()`
 * persistence and queue dispatch path without adding an HTTP webhook route.
 *
 * Usage:
 *   pnpm run stripe:listen
 *   pnpm run stripe:listen -- --events invoice.paid,customer.subscription.updated
 *
 * Local development only; refused on staging/production or non-local databases.
 */

import { spawn } from 'node:child_process'
import { addGracefulShutdownDrainCallback, gracefulShutdown } from '@data-stores/graceful-shutdown'
import { ingestStripeEvent } from '@services/stripe/events'
import { stripeListenExtraArgs } from './env.mts'
import { runStripeListener } from './listener.mts'

async function main() {
  const listener = runStripeListener({
    env: process.env,
    extraArgs: stripeListenExtraArgs(process.argv.slice(2)),
    spawn,
    ingest: ingestStripeEvent,
    log: console.log,
    logError: console.error,
    stderr: process.stderr,
  })

  addGracefulShutdownDrainCallback(() => listener.stop())

  console.log('[stripe:listen] Starting Stripe CLI. Wait for Ready! before starting checkout.')
  const exitCode = await listener.done
  if (exitCode !== 0) {
    process.exitCode = exitCode
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
  .finally(() => {
    void gracefulShutdown()
      .catch(console.error)
      .then(() => {
        setTimeout(() => process.exit(process.exitCode ?? 0), 250).unref()
      })
  })
