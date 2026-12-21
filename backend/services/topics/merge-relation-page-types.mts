import type { relationReferences } from './merge-relations.mts'

export type TopicMergeRelationTable = keyof typeof relationReferences

export const electedRelations = [
  {
    endpoint: 'object',
    table: 'relation__post__category__topic',
    work: 'topic_merge_post_category_topic_parent_mappings',
    owners: 'topic_merge_post_category_topic_vote_owners',
  },
  {
    endpoint: 'object',
    table: 'relation__rss_feed_item__category__topic',
    work: 'topic_merge_rss_feed_item_category_topic_parent_mappings',
    owners: 'topic_merge_rss_feed_item_category_topic_vote_owners',
  },
  {
    endpoint: 'both',
    table: 'relation__topic__category__topic',
    work: 'topic_merge_topic_category_topic_parent_mappings',
    owners: 'topic_merge_topic_category_topic_vote_owners',
  },
  {
    endpoint: 'subject',
    table: 'relation__topic__faq__post',
    work: 'topic_merge_topic_faq_post_parent_mappings',
    owners: 'topic_merge_topic_faq_post_vote_owners',
  },
  {
    endpoint: 'subject',
    table: 'relation__topic__faq__url',
    work: 'topic_merge_topic_faq_url_parent_mappings',
    owners: 'topic_merge_topic_faq_url_vote_owners',
  },
  {
    endpoint: 'subject',
    table: 'relation__topic__guide__url',
    work: 'topic_merge_topic_guide_url_parent_mappings',
    owners: 'topic_merge_topic_guide_url_vote_owners',
  },
  {
    endpoint: 'subject',
    table: 'relation__topic__landing_page__url',
    work: 'topic_merge_topic_landing_page_url_parent_mappings',
    owners: 'topic_merge_topic_landing_page_url_vote_owners',
  },
  {
    endpoint: 'both',
    table: 'relation__topic__publisher_type__topic',
    work: 'topic_merge_topic_publisher_type_topic_parent_mappings',
    owners: 'topic_merge_topic_publisher_type_topic_vote_owners',
  },
  {
    endpoint: 'subject',
    table: 'relation__topic__related__post',
    work: 'topic_merge_topic_related_post_parent_mappings',
    owners: 'topic_merge_topic_related_post_vote_owners',
  },
  {
    endpoint: 'both',
    table: 'relation__topic__related__topic',
    work: 'topic_merge_topic_related_topic_parent_mappings',
    owners: 'topic_merge_topic_related_topic_vote_owners',
  },
  {
    endpoint: 'subject',
    table: 'relation__topic__related__url',
    work: 'topic_merge_topic_related_url_parent_mappings',
    owners: 'topic_merge_topic_related_url_vote_owners',
  },
  {
    endpoint: 'subject',
    table: 'relation__topic__terms_of_service__url',
    work: 'topic_merge_topic_term_of_service_url_parent_mappings',
    owners: 'topic_merge_topic_term_of_service_url_vote_owners',
  },
  {
    endpoint: 'object',
    table: 'relation__user__category__topic',
    work: 'topic_merge_user_category_topic_parent_mappings',
    owners: 'topic_merge_user_category_topic_vote_owners',
  },
] as const
export type TopicMergeRelationMappingTable = (typeof electedRelations)[number]['work']

export type TopicMergeRelationCursor = {
  phase: number
  columnPosition: number
  rowId: string | null
  subjectId: string | null
  objectId: string | null
}
export type TopicMergeRelationWorkItem = {
  priority: number
  old_subject_id: string
  old_relation_id: string
  next_subject_id: string | null
  next_relation_id: string | null
}
export const initialTopicMergeRelationCursor: TopicMergeRelationCursor = {
  phase: 0,
  columnPosition: 0,
  rowId: null,
  subjectId: null,
  objectId: null,
}
export function topicMergeRelationWorkTables(table: TopicMergeRelationTable) {
  const entry = electedRelations.find(item => item.table === table)
  if (!entry) throw new TypeError(`Not an elected topic relation: ${table}`)
  return { work: entry.work, owners: entry.owners, endpoint: entry.endpoint }
}
