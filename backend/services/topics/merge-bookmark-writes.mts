import type { TransactionQuery } from '@data-stores/psql'

const bookmarkTables = [
  { name: 'relation__community__mute__topic' },
  { name: 'relation__post__mentioned__topic' },
  { name: 'relation__topic__mentioned__post' },
  { name: 'relation__topic__parent__topic' },
  { name: 'relation__user__block__topic' },
  { name: 'relation__user__dismiss_recommendation__topic' },
  { name: 'relation__user__follow__topic' },
  { name: 'relation__user__mute__topic' },
  { name: 'relation__user__subscribe_posts__topic' },
  { name: 'relation__user__subscribe_rss_feed_items__topic' },
] as const

export type TopicMergeBookmarkTableName = (typeof bookmarkTables)[number]['name']

export function deleteLosingBookmark(
  query: TransactionQuery,
  table: TopicMergeBookmarkTableName,
  values: [string, string],
) {
  const relation = bookmarkTables.find(candidate => candidate.name === table)
  if (!relation) return
  return query(
    `/* processTopicMergeBookmarkPage loser */ DELETE FROM ${relation.name}
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
    values,
  )
}

export function moveBookmark(
  query: TransactionQuery,
  table: TopicMergeBookmarkTableName,
  values: [string, string, string, string],
) {
  const relation = bookmarkTables.find(candidate => candidate.name === table)
  if (!relation) return
  return query(
    `/* processTopicMergeBookmarkPage move */ UPDATE ${relation.name}
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
    values,
  )
}
