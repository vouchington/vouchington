import type { MessageKey } from '@ts-shared/ui-messages'
import type { Post } from '@/types/posts'

export const RECOMMENDATION_STATUS_LABEL_KEYS: Record<
  NonNullable<Post['topic_recommendation']>['status'],
  MessageKey
> = {
  pending: 'extracted.topicRecommendations.topicRecommendationFilters.pending_331551b0',
  approved: 'extracted.topicRecommendations.topicRecommendationFilters.approved_87b42e40',
  rejected: 'extracted.topicRecommendations.topicRecommendationFilters.rejected_aea4a04a',
}
