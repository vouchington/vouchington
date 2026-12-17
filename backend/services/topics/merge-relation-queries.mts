import type { TopicMergeRelationMappingTable } from './merge-relation-page-types.mts'
import { postCategoryTopic } from './merge-sql-post-category-topic.mts'
import { rssFeedItemCategoryTopic } from './merge-sql-rss-feed-item-category-topic.mts'
import { topicCategoryTopic } from './merge-sql-topic-category-topic.mts'
import { topicFaqPost } from './merge-sql-topic-faq-post.mts'
import { topicFaqUrl } from './merge-sql-topic-faq-url.mts'
import { topicGuideUrl } from './merge-sql-topic-guide-url.mts'
import { topicLandingPageUrl } from './merge-sql-topic-landing-page-url.mts'
import { topicPublisherTypeTopic } from './merge-sql-topic-publisher-type-topic.mts'
import { topicRelatedPost } from './merge-sql-topic-related-post.mts'
import { topicRelatedTopic } from './merge-sql-topic-related-topic.mts'
import { topicRelatedUrl } from './merge-sql-topic-related-url.mts'
import { topicTermsOfServiceUrl } from './merge-sql-topic-terms-of-service-url.mts'
import { userCategoryTopic } from './merge-sql-user-category-topic.mts'

export const relationQueries = {
  topic_merge_post_category_topic_parent_mappings: postCategoryTopic,
  topic_merge_rss_feed_item_category_topic_parent_mappings: rssFeedItemCategoryTopic,
  topic_merge_topic_category_topic_parent_mappings: topicCategoryTopic,
  topic_merge_topic_faq_post_parent_mappings: topicFaqPost,
  topic_merge_topic_faq_url_parent_mappings: topicFaqUrl,
  topic_merge_topic_guide_url_parent_mappings: topicGuideUrl,
  topic_merge_topic_landing_page_url_parent_mappings: topicLandingPageUrl,
  topic_merge_topic_publisher_type_topic_parent_mappings: topicPublisherTypeTopic,
  topic_merge_topic_related_post_parent_mappings: topicRelatedPost,
  topic_merge_topic_related_topic_parent_mappings: topicRelatedTopic,
  topic_merge_topic_related_url_parent_mappings: topicRelatedUrl,
  topic_merge_topic_term_of_service_url_parent_mappings: topicTermsOfServiceUrl,
  topic_merge_user_category_topic_parent_mappings: userCategoryTopic,
} satisfies Record<TopicMergeRelationMappingTable, unknown>
