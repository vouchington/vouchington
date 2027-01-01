import { write } from '@data-stores/psql'
import { softDeleteEntityRelation } from '@services/entity-relations/delete'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import type { PrivateUser } from '@voucha/types/entities/user'

const BATCH_SIZE = 100

/**
 * Removes the member's vouches on every address of the page, since the page shows them as one.
 * Reads the primary: a lagging replica would leave a vouch the member just added.
 */
export async function removeUrlVouches(currentUser: PrivateUser, urlId: string): Promise<void> {
  const relation = getEntityRelationMetadataOrThrow({
    subjectType: 'user',
    objectType: 'url',
    predicate: 'vouch',
  })
  /* oxlint-disable no-await-in-loop -- Each batch reads what the previous batch left. */
  while (true) {
    const { rows } = await write<{ id: string }>(
      `/* findOwnUrlVouches */
      SELECT address.id
      FROM urls requested
      JOIN urls address
        ON address.id = COALESCE(requested.canonical_url_id, requested.id)
        OR address.canonical_url_id = COALESCE(requested.canonical_url_id, requested.id)
      JOIN relation__user__vouch__url vouch ON vouch.object_id = address.id
      WHERE requested.id = $1
        AND vouch.subject_id = $2 AND vouch.deleted_at IS NULL
      LIMIT $3`,
      [urlId, currentUser.id, BATCH_SIZE],
    )
    await softDeleteEntityRelation(currentUser, relation, currentUser, rows)
    if (rows.length < BATCH_SIZE) return
  }
  /* oxlint-enable no-await-in-loop */
}
