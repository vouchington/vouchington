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
  // Primary: a lagging replica would still show a note its author or staff just removed.
  const { rows } = await write<{
    id: string
    note: string
    position: number
  }>(sql`/* getFollowingVouchNotes */
    SELECT n.id, n.note, wanted.position::int AS position
    FROM unnest(${pairs.map(pair => pair.user.id)}::uuid[], ${pairs.map(pair => pair.page)}::uuid[])
      WITH ORDINALITY AS wanted(user_id,url_id,position)
    JOIN LATERAL (
      SELECT candidate.id, candidate.note FROM urls address
      JOIN url_vouch_notes candidate ON candidate.url_id=address.id AND candidate.user_id=wanted.user_id
      WHERE address.id=wanted.url_id OR address.canonical_url_id=wanted.url_id
      ORDER BY candidate.id LIMIT 1
    ) n ON true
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
