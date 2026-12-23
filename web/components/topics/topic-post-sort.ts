import type { Translator } from '@ts-shared/ui-messages'
import type { User } from '@/types/user'

export function topicPostSortOptions(t: Translator) {
  return [
    {
      label: t('extracted.lib.feedRouteConfigData.following_344b4271'),
      value: 'following_new',
      description: t('shared.postSort.followedFirst'),
    },
    {
      label: t('extracted.feed.feedPostListPage.hot_0ec53894'),
      value: 'hot',
      description: t('extracted.feed.feedPostListPage.sortByTrendingScore_f85080e3'),
    },
    {
      label: t('extracted.comments.commentTree.new_18fdd549'),
      value: 'new',
      description: t('extracted.feed.feedPostListPage.sortByMostRecent_20464d27'),
    },
  ]
}

const TOPIC_POST_SORT_VALUES = new Set(['following_new', 'hot', 'new'])
const STANDARD_POST_SORT_VALUES = new Set(['hot', 'new', 'relevance'])

export function getTopicPostSort(rawSort: unknown, currentUser: User | null | undefined): string {
  if (rawSort === 'relevance') return 'relevance'
  if (typeof rawSort === 'string' && TOPIC_POST_SORT_VALUES.has(rawSort)) {
    return rawSort === 'following_new' && !currentUser ? 'new' : rawSort
  }
  return currentUser ? 'following_new' : 'new'
}

export function getStandardPostSort(rawSort: unknown): string {
  return typeof rawSort === 'string' && STANDARD_POST_SORT_VALUES.has(rawSort) ? rawSort : 'new'
}
