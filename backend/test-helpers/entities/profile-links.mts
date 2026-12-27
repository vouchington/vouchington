import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

/**
 * Inserts a profile link without its service, so no cache eviction (and no invalidation marker that
 * would stop the next read from being stored) happens.
 */
export async function insertTestProfileLink(
  userId: string,
  link: { name: string; sortOrder?: number; linkType?: 'url' | 'github' },
): Promise<string> {
  const { rows } = await write<{ id: string }>(sql`/* insertTestProfileLink */
    INSERT INTO user_profile_links (user_id, link_type, name, sort_order)
    VALUES (${userId}, ${link.linkType ?? 'url'}, ${link.name}, ${link.sortOrder ?? 0})
    RETURNING id
  `)
  return rows[0]!.id
}

/** Attaches an image inside the transaction that already bound its surface placement. */
export async function setTestProfileLinkImage(
  linkId: string,
  imageId: string,
  query: TransactionQuery,
): Promise<void> {
  await query(sql`/* setTestProfileLinkImage */
    UPDATE user_profile_links SET image_id = ${imageId} WHERE id = ${linkId}
  `)
}
