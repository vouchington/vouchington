import { readProofExpiryCandidates } from '@services/posts/proof-expiry-candidates'
import { expirePostProofRequest } from '@services/posts/proof-expiry'
import { enqueuePostProofExpiry } from '@queues/notifications/enqueues/post-proof-expiry'
import type { PostProofExpiryData } from '@queues/background/enqueues/notifications-domain'
import { getNotificationsWorkLimit } from '@services/notifications/work-limits'

/** Walk one capped window; each mutation rechecks eligibility on the primary. */
export async function processPostProofExpiry(data: PostProofExpiryData = {}) {
  const evaluatedAt = data.evaluatedAt ?? new Date().toISOString()
  const pageSize = getNotificationsWorkLimit('post_proof_expiry_page_size')
  const rows = await readProofExpiryCandidates({
    evaluatedAt,
    after: data.after,
    limit: pageSize,
  })
  const errors: unknown[] = []
  /* oxlint-disable no-await-in-loop -- each deletion commits independently */
  for (const row of rows) {
    if (!row.eligible) continue
    // A failure cannot stop the continuation from reaching later requests.
    // no-mistakes-disable-next-line query-reached-per-item: each deletion preserves a separate post transaction and the page caps the number of candidates.
    await expirePostProofRequest(row.post_id, row.id).catch((err: unknown) => {
      // oxlint-disable-next-line no-mistakes/no-object-mutation -- Preserve every deletion failure in order without copying earlier errors on each rejection.
      errors.push(err)
    })
  }
  /* oxlint-enable no-await-in-loop */
  const last = rows.at(-1)
  if (rows.length === pageSize && last) {
    await enqueuePostProofExpiry({ evaluatedAt, after: { deadline: last.deadline, id: last.id } })
  }
  if (errors.length) throw new AggregateError(errors, 'Post proof expiry failed')
  return { scanned: rows.length, hasMore: rows.length === pageSize }
}
