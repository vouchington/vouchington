import { getEntityRelationsWorkLimit } from './work-limits.mts'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { lockActiveUserSubjectsForMutation } from '@services/user-deletions/active-user-mutation-lock'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export async function editUrlVouchNote(userId: string, addressId: string, note: string | null) {
  await using query = await beginTransaction()
  // lock-reason: prevents: a note surviving account erasure; writer: account deletion.
  await lockActiveUserSubjectsForMutation(query, [userId])
  await saveUrlVouchNote(query, userId, addressId, note)
  await query.commit()
}

/** Lock the actual votes, including any aliases merged by a later crawl. */
export async function saveUrlVouchNote(
  query: TransactionQuery,
  userId: string,
  addressId: string,
  note: string | null,
) {
  const limit = getEntityRelationsWorkLimit('alias_resolution_batch_size')
  const ids: string[] = []
  while (true) {
    const after: string | null = ids.at(-1) ?? null
    // lock-reason: prevents: a note outliving its vouch; writer: softDeleteEntityRelation.
    /* oxlint-disable no-await-in-loop -- Each page starts after the last locked address. */
    // no-mistakes-disable-next-line query-reached-per-item: keyset batches lock all vouched addresses in order, never one lookup per result.
    const { rows } = await query<{ object_id: string }>(sql`/* lockUrlVouchForNote */
    SELECT v.object_id
    FROM urls requested
    JOIN urls address ON address.id = COALESCE(requested.canonical_url_id, requested.id)
      OR address.canonical_url_id = COALESCE(requested.canonical_url_id, requested.id)
    JOIN relation__user__vouch__url v ON v.object_id = address.id
    WHERE requested.id = ${addressId} AND v.subject_id = ${userId} AND v.deleted_at IS NULL
      AND (${after}::uuid IS NULL OR v.object_id > ${after})
    ORDER BY v.object_id LIMIT ${limit} FOR NO KEY UPDATE OF v
  `)
    /* oxlint-enable no-await-in-loop */
    for (const row of rows) ids.push(row.object_id)
    if (rows.length < limit) break
  }
  assert(ids.length, 404, 'Vouch not found')
  if (note === null) {
    await query(sql`/* clearUrlVouchNote */
      DELETE FROM url_vouch_notes WHERE user_id = ${userId} AND url_id = ANY(${ids}::uuid[])
    `)
    return
  }
  // Use a fresh snapshot after waiting on the locks. Preserve the displayed report target.
  await query(sql`/* saveUrlVouchNote */
    WITH winner AS (
      SELECT COALESCE((SELECT url_id FROM url_vouch_notes
        WHERE user_id=${userId} AND url_id=ANY(${ids}::uuid[]) ORDER BY id LIMIT 1), ${ids[0]}::uuid) AS url_id
    ), discarded AS (
      DELETE FROM url_vouch_notes WHERE user_id=${userId} AND url_id=ANY(${ids}::uuid[])
        AND url_id <> (SELECT url_id FROM winner)
    )
    INSERT INTO url_vouch_notes (user_id, url_id, note)
    SELECT ${userId}, url_id, ${note} FROM winner
    ON CONFLICT (user_id, url_id) DO UPDATE SET note = EXCLUDED.note
  `)
}
