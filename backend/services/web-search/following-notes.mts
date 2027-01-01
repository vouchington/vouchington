import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { LinkSearchResult } from './types.mts'

/** REST only. The following query has already checked each named voucher's audience and blocks. */
export async function addFollowingNotes(results: LinkSearchResult[]) {
  const pairs = results.flatMap(result =>
    result.endorsements.flatMap(group =>
      group.signal === 'vouched'
        ? group.users.map(user => ({ user, page: result.url.canonical_url_id ?? result.url.id }))
        : [],
    ),
  )
  if (!pairs.length) return results
  const { rows } = await write<{
    id: string
    note: string
    position: number
  }>(sql`/* getFollowingVouchNotes */
    SELECT n.id, n.note, wanted.position::int AS position
    FROM unnest(${pairs.map(pair => pair.user.id)}::uuid[], ${pairs.map(pair => pair.page)}::uuid[])
      WITH ORDINALITY AS wanted(user_id,url_id,position)
    JOIN url_vouch_notes n USING (user_id,url_id)
  `)
  const notes = new Map(rows.map(row => [row.position, { id: row.id, text: row.note }]))
  let position = 0
  return results.map(result => ({
    ...result,
    endorsements: result.endorsements.map(group =>
      group.signal !== 'vouched'
        ? group
        : {
            ...group,
            users: group.users.map(user => {
              const note = notes.get(++position)
              return note ? { ...user, vouch_note: note } : user
            }),
          },
    ),
  }))
}
