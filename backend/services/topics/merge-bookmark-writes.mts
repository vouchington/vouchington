import type { TransactionQuery } from '@data-stores/psql'
import type { TopicMergeBookmarkTableName } from './merge-reference-sql.mts'

export function deleteLosingBookmark(
  query: TransactionQuery,
  table: TopicMergeBookmarkTableName,
  values: [string, string],
) {
  switch (table) {
    case 'relation__community__mute__topic':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__community__mute__topic
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__post__mentioned__topic':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__post__mentioned__topic
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__topic__mentioned__post':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__topic__mentioned__post
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__topic__parent__topic':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__topic__parent__topic
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__block__topic':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__user__block__topic
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__dismiss_recommendation__topic':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__user__dismiss_recommendation__topic
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__follow__topic':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__user__follow__topic
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__mute__topic':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__user__mute__topic
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__subscribe_posts__topic':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__user__subscribe_posts__topic
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__subscribe_rss_feed_items__topic':
      return query(
        `/* processTopicMergeBookmarkPage loser */ DELETE FROM relation__user__subscribe_rss_feed_items__topic
    WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
  }
}

export function moveBookmark(
  query: TransactionQuery,
  table: TopicMergeBookmarkTableName,
  values: [string, string, string, string],
) {
  switch (table) {
    case 'relation__community__mute__topic':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__community__mute__topic
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__post__mentioned__topic':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__post__mentioned__topic
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__topic__mentioned__post':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__topic__mentioned__post
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__topic__parent__topic':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__topic__parent__topic
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__block__topic':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__user__block__topic
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__dismiss_recommendation__topic':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__user__dismiss_recommendation__topic
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__follow__topic':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__user__follow__topic
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__mute__topic':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__user__mute__topic
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__subscribe_posts__topic':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__user__subscribe_posts__topic
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
    case 'relation__user__subscribe_rss_feed_items__topic':
      return query(
        `/* processTopicMergeBookmarkPage move */ UPDATE relation__user__subscribe_rss_feed_items__topic
    SET subject_id = $3::uuid,object_id = $4::uuid WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
        values,
      )
  }
}
