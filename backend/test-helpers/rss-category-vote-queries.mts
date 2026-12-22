export function expectedCategoryVoteRead(
  table: string,
  column: string,
  item: string,
  object: string,
) {
  return {
    text: `/* reconcileRssFeedItemCategorySnapshots unsupportedRelations */
      SELECT relation.id FROM ${table} relation
      JOIN unnest($1::uuid[], $2::uuid[]) AS mapping(rss_feed_item_id, object_id)
        ON relation.subject_id = mapping.rss_feed_item_id AND relation.object_id = mapping.object_id
      WHERE relation.deleted_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM rss_feed_item_categories category
        WHERE category.rss_feed_item_id = mapping.rss_feed_item_id AND category.${column} = mapping.object_id)
      ORDER BY relation.id`,
    values: [[item], [object]],
  }
}
