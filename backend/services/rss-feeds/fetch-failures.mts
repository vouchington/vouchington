import { read } from '@data-stores/psql'
import onError from '@modules/on-error'
import sql from 'sql-template-strings'
import { softDeleteRssFeedById } from './delete.mts'
import { isPermanentRssFetchError } from './is-permanent-fetch-error.mts'

type RssFeedFetchFailurePolicy = {
  url_hostname_id: string
  feed_unreliable_status_codes: number[] | null
  hostname_unreliable_status_codes: number[] | null
}

function getEffectiveUnreliableStatusCodes(
  policy: RssFeedFetchFailurePolicy | null | undefined,
): readonly number[] {
  return policy?.feed_unreliable_status_codes ?? policy?.hostname_unreliable_status_codes ?? []
}

async function getEffectiveFetchUnreliableStatusCodes(
  policy: RssFeedFetchFailurePolicy | null | undefined,
  fetchHostnameId: string,
): Promise<readonly number[]> {
  if (!policy) return []
  if (policy.feed_unreliable_status_codes !== null) return policy.feed_unreliable_status_codes
  if (fetchHostnameId === policy.url_hostname_id) return getEffectiveUnreliableStatusCodes(policy)

  const { rows } = await read<{ unreliable_status_codes: number[] | null }>(
    sql`/* getEffectiveFetchUnreliableStatusCodes */
      SELECT unreliable_status_codes
      FROM url_hostnames
      WHERE id = ${fetchHostnameId}
      LIMIT 1
    `,
  )
  return rows[0]?.unreliable_status_codes ?? []
}

export async function maybeSoftDeletePermanentFetchErrorForFetch({
  error,
  feedUrl,
  rssFeedId,
  policy,
  fetchHostnameId,
}: {
  error: unknown
  feedUrl: string
  rssFeedId: string
  policy: RssFeedFetchFailurePolicy | null | undefined
  fetchHostnameId: string
}): Promise<boolean> {
  return maybeSoftDeletePermanentFetchError({
    error,
    feedUrl,
    rssFeedId,
    unreliableStatusCodes: await getEffectiveFetchUnreliableStatusCodes(policy, fetchHostnameId),
  })
}

async function maybeSoftDeletePermanentFetchError({
  error,
  feedUrl,
  rssFeedId,
  unreliableStatusCodes = [],
}: {
  error: unknown
  feedUrl: string
  rssFeedId: string
  unreliableStatusCodes?: readonly number[]
}): Promise<boolean> {
  if (!isPermanentRssFetchError(error, { unreliableStatusCodes })) return false
  const softDeleted = await softDeleteRssFeedById(rssFeedId)
  if (!softDeleted) return false
  const cause = error instanceof Error ? error : new Error(String(error))
  const reportError = new Error(`RSS feed permanently broken and soft-deleted: ${feedUrl}`, {
    cause,
  })
  // oxlint-disable-next-line no-mistakes/no-object-assign-error -- Attach feed diagnostics to the original error for reporting.
  Object.assign(reportError, {
    extra: { rssFeedId, rssFeedUrl: feedUrl, action: 'softDeleted' },
    tags: { operation: 'fetchRssFeed.permanentError' },
  })
  onError(reportError)
  return true
}
