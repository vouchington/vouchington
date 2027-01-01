import { write } from '@data-stores/psql'
import { softDeleteEntityRelation } from '@services/entity-relations/delete'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import type { PrivateUser } from '@voucha/types/entities/user'

/**
 * Removes the member's vouches on every address of the page, since the page shows them as one.
 * Reads the primary: a lagging replica would leave a vouch the member just added.
 */
export async function removeUrlVouches(currentUser: PrivateUser, urlId: string): Promise<void> {
  const { rows } = await write<{ id: string }>(
    `/* findOwnUrlVouches */
    SELECT address.id
    FROM urls requested
    JOIN urls address
      ON address.id = COALESCE(requested.canonical_url_id, requested.id)
      OR address.canonical_url_id = COALESCE(requested.canonical_url_id, requested.id)
    JOIN relation__user__vouch__url vouch ON vouch.object_id = address.id
    WHERE requested.id = $1
      AND vouch.subject_id = $2 AND vouch.deleted_at IS NULL`,
    [urlId, currentUser.id],
  )
  if (rows.length === 0) return
  const relation = getEntityRelationMetadataOrThrow({
    subjectType: 'user',
    objectType: 'url',
    predicate: 'vouch',
  })
  await softDeleteEntityRelation(currentUser, relation, currentUser, rows)
}
