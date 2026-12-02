import type { TransactionQuery } from '@data-stores/psql'

/** Makes the 1k alias feed page selective against unrelated categories. */
export async function seedAliasFeedNoise(transaction: TransactionQuery): Promise<void> {
  const { rows } = await transaction<{ id: string }>(
    `/* seedExplainAliasFeedNoise identities */
     INSERT INTO rss_category_identities (category_text)
     SELECT 'explain-alias-noise-' || n FROM generate_series(0, 9) AS n
     ON CONFLICT (category_text) DO UPDATE
       SET category_text = EXCLUDED.category_text RETURNING id`,
  )
  const ids = rows.map(row => row.id)
  await transaction(
    `/* seedExplainAliasFeedNoise categories */
     INSERT INTO rss_feed_categories (rss_feed_id, category_identity_id)
     SELECT feed.id, identity.id
     FROM (SELECT id FROM rss_feeds ORDER BY id LIMIT 2000) feed
     CROSS JOIN UNNEST($1::uuid[]) identity(id)
     ON CONFLICT DO NOTHING`,
    [ids],
  )
}

export async function rearmAliasFanIn(
  transaction: TransactionQuery,
  identityId: string,
  table: 'rss_feed_categories' | 'rss_feed_item_categories',
) {
  await transaction(
    `/* rearmExplainAliasFanIn */ UPDATE ${table}
     SET topic_id = NULL WHERE category_identity_id = $1::uuid`,
    [identityId],
  )
}
