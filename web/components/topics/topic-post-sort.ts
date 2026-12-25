import type { Translator } from '@ts-shared/ui-messages'
import type { User } from '@/types/user'

const TOPIC_POST_SORTS = [
  {
    value: 'following_new',
    labelKey: 'extracted.lib.feedRouteConfigData.following_344b4271',
    descriptionKey: 'shared.postSort.followedFirst',
  },
  {
    value: 'hot',
    labelKey: 'extracted.feed.feedPostListPage.hot_0ec53894',
    descriptionKey: 'extracted.feed.feedPostListPage.sortByTrendingScore_f85080e3',
  },
  {
    value: 'new',
    labelKey: 'extracted.comments.commentTree.new_18fdd549',
    descriptionKey: 'extracted.feed.feedPostListPage.sortByMostRecent_20464d27',
  },
] as const

export function topicPostSortOptions(t: Translator) {
  return TOPIC_POST_SORTS.map(({ value, labelKey, descriptionKey }) => ({
    label: t(labelKey),
    value,
    description: t(descriptionKey),
  }))
}

const TOPIC_POST_SORT_VALUES = new Set<string>(TOPIC_POST_SORTS.map(sort => sort.value))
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
