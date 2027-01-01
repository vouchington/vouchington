import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { lockActiveUserSubjectsForMutation } from '@services/user-deletions/active-user-mutation-lock'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export async function editUrlVouchNote(userId: string, addressId: string, note: string | null) {
  await using query = await beginTransaction()
  // lock-reason: prevents: a note surviving account erasure; writer: account deletion.
  await lockActiveUserSubjectsForMutation(query, [userId])
  // lock-reason: prevents: a note outliving its last vouch; writer: softDeleteEntityRelation.
  const { rows } = await query<{ page_id: string }>(sql`/* lockUrlVouchForNote */
    SELECT COALESCE(requested.canonical_url_id, requested.id) AS page_id
    FROM urls requested
    JOIN urls address ON address.id = COALESCE(requested.canonical_url_id, requested.id)
      OR address.canonical_url_id = COALESCE(requested.canonical_url_id, requested.id)
    JOIN relation__user__vouch__url v ON v.object_id = address.id
    WHERE requested.id = ${addressId} AND v.subject_id = ${userId} AND v.deleted_at IS NULL
    LIMIT 1 FOR NO KEY UPDATE OF v
  `)
  const page = rows[0]
  assert(page, 404, 'Vouch not found')
  if (note === null) {
    await query(sql`/* clearUrlVouchNote */
      DELETE FROM url_vouch_notes WHERE user_id = ${userId} AND url_id = ${page.page_id}
    `)
  } else {
    await saveUrlVouchNote(query, userId, page.page_id, note)
  }
  await query.commit()
}

/** Caller has locked the active author and inserted or locked a live vouch on this page. */
export async function saveUrlVouchNote(
  query: TransactionQuery,
  userId: string,
  pageId: string,
  note: string,
) {
  await query(sql`/* saveUrlVouchNote */
    INSERT INTO url_vouch_notes (user_id, url_id, note)
    VALUES (${userId}, ${pageId}, ${note})
    ON CONFLICT (user_id, url_id) DO UPDATE SET note = EXCLUDED.note
  `)
}
