import { beginTransaction } from '@data-stores/psql'
import { drainHostnameCacheInvalidationWork } from '@services/entity-cache/hostname-invalidation-drain'
import { enqueueHostnameCacheInvalidation } from '@services/entity-cache/hostname-invalidation-work'
import onError from '@modules/on-error'
import { resolveDnsCanary } from '@services/urls-hostnames/dns-canary'

const MAX_CONSECUTIVE_DNS_FAILURES = 3

/**
 * Records a DNS lookup failure for the given hostname. Before incrementing the counter,
 * performs a canary DNS lookup to verify that our own resolver is functional. If the canary
 * also fails, the error is logged but the counter is left unchanged — the failure is on our
 * side, not the target host's.
 *
 * Counter semantics:
 * - If last_dns_failure_at is NULL or older than 7 days, the counter resets to 1 (stale
 *   failures should not compound with new ones).
 * - Otherwise the counter is incremented.
 * - When the counter reaches MAX_CONSECUTIVE_DNS_FAILURES, is_crawlable is set to FALSE and
 *   dns_disabled_at is stamped. The hostname stays disabled until an admin clears it.
 */
export async function recordHostnameDnsFailure(
  hostnameId: string,
  resolveCanary: () => Promise<void> = resolveDnsCanary,
): Promise<void> {
  try {
    await resolveCanary()
  } catch (err) {
    // Our own DNS resolver appears to be down. Do not penalise the target host.
    onError(
      new Error('DNS canary lookup failed — skipping hostname DNS failure counter increment', {
        cause: err instanceof Error ? err : undefined,
      }),
    )
    return
  }

  await recordHostnameConfigurationFailure(hostnameId)
}

/**
 * Records a target-hostname configuration failure without running the DNS canary.
 * Use this for failures that prove the target hostname is misconfigured but do not
 * depend on our resolver health, such as TLS certificate hostname mismatches.
 */
export async function recordHostnameConfigurationFailure(hostnameId: string): Promise<void> {
  // Single atomic UPDATE — avoids the CTE lost-update race where two concurrent transactions
  // both read the same pre-update value and write identical incremented values.
  // PostgreSQL locks the row at UPDATE time, so the right-hand CASE expressions always evaluate
  // against the latest committed row values.
  await using transaction = await beginTransaction()
  const { rows } = await transaction<{ crawlability_changed: boolean }>(
    `/* recordHostnameConfigurationFailure */
    UPDATE url_hostnames SET
      consecutive_dns_failures = CASE
        WHEN last_dns_failure_at IS NULL
          OR last_dns_failure_at < CURRENT_TIMESTAMP - INTERVAL '7 days'
        THEN 1
        ELSE consecutive_dns_failures + 1
      END,
      last_dns_failure_at = CURRENT_TIMESTAMP,
      is_crawlable = CASE
        WHEN CASE
          WHEN last_dns_failure_at IS NULL
            OR last_dns_failure_at < CURRENT_TIMESTAMP - INTERVAL '7 days'
          THEN 1
          ELSE consecutive_dns_failures + 1
        END >= $2 THEN FALSE
        ELSE is_crawlable
      END,
      dns_disabled_at = CASE
        WHEN CASE
          WHEN last_dns_failure_at IS NULL
            OR last_dns_failure_at < CURRENT_TIMESTAMP - INTERVAL '7 days'
          THEN 1
          ELSE consecutive_dns_failures + 1
        END >= $2 AND dns_disabled_at IS NULL
        THEN CURRENT_TIMESTAMP
        ELSE dns_disabled_at
      END
    WHERE id = $1
    RETURNING old.is_crawlable IS DISTINCT FROM new.is_crawlable AS crawlability_changed
  `,
    [hostnameId, MAX_CONSECUTIVE_DNS_FAILURES],
  )
  // Only crawlability is cached; the failure counters are not.
  const changed = rows[0]?.crawlability_changed ?? false
  if (changed) await enqueueHostnameCacheInvalidation(transaction, [hostnameId])
  await transaction.commit()
  if (changed)
    await drainHostnameCacheInvalidationWork({ hostnameIds: [hostnameId] }).catch(onError)
}
