import { entityRelationMetadatum } from '@voucha/types/entities/entity-relations-metadata'
import { topicMergeRelationScratchNames } from '@voucha/types/entities/topic-merge-relation-scratch'
import type { relationReferences } from './merge-relations.mts'

export type TopicMergeRelationTable = keyof typeof relationReferences

export type TopicMergeRelationMappingTable =
  | 'topic_merge_post_category_topic_parent_mappings'
  | 'topic_merge_rss_feed_item_category_topic_parent_mappings'
  | 'topic_merge_topic_category_topic_parent_mappings'
  | 'topic_merge_topic_faq_post_parent_mappings'
  | 'topic_merge_topic_faq_url_parent_mappings'
  | 'topic_merge_topic_guide_url_parent_mappings'
  | 'topic_merge_topic_landing_page_url_parent_mappings'
  | 'topic_merge_topic_publisher_type_topic_parent_mappings'
  | 'topic_merge_topic_related_post_parent_mappings'
  | 'topic_merge_topic_related_topic_parent_mappings'
  | 'topic_merge_topic_related_url_parent_mappings'
  | 'topic_merge_topic_term_of_service_url_parent_mappings'
  | 'topic_merge_user_category_topic_parent_mappings'

export type TopicMergeRelationOwnerTable =
  | 'topic_merge_post_category_topic_vote_owners'
  | 'topic_merge_rss_feed_item_category_topic_vote_owners'
  | 'topic_merge_topic_category_topic_vote_owners'
  | 'topic_merge_topic_faq_post_vote_owners'
  | 'topic_merge_topic_faq_url_vote_owners'
  | 'topic_merge_topic_guide_url_vote_owners'
  | 'topic_merge_topic_landing_page_url_vote_owners'
  | 'topic_merge_topic_publisher_type_topic_vote_owners'
  | 'topic_merge_topic_related_post_vote_owners'
  | 'topic_merge_topic_related_topic_vote_owners'
  | 'topic_merge_topic_related_url_vote_owners'
  | 'topic_merge_topic_term_of_service_url_vote_owners'
  | 'topic_merge_user_category_topic_vote_owners'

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
export function topicMergeRelationWorkTables(table: TopicMergeRelationTable): {
  work: TopicMergeRelationMappingTable
  owners: TopicMergeRelationOwnerTable
} {
  const metadata = entityRelationMetadatum.find(item => item.table_name === table)!
  const { mappings, owners } = topicMergeRelationScratchNames(metadata)
  return {
    work: mappings as TopicMergeRelationMappingTable,
    owners: owners as TopicMergeRelationOwnerTable,
  }
}

export type CompanionRow = {
  id: string
  subject_id: string
  object_id: string
  deleted_at: Date | null
  group_index: number
}
