import { foldName } from '@ts-shared/utils/fold-name'
// Search data, constants, and API logic for the global command search dialog.
import type { MessageKey, createTranslator } from '@ts-shared/ui-messages'
import { postRouteConfigs } from '@/lib/route-configs'
import type { PostType } from '@/types/posts'
import {
  searchTopicsOnly,
  searchCommunitiesOnly,
  searchGroupOnly,
  searchPostsOnly,
  searchNewsOnly,
  searchDomainsOnly,
  searchFediverseOnly,
} from './command-search-data-search'
import { DERIVED_PAGE_SHORTCUTS } from '@/lib/navigation/derive-page-shortcuts'

export type SearchTab =
  | 'all'
  | 'topics'
  | 'people'
  | 'sources'
  | 'lists'
  | 'communities'
  | 'posts'
  | 'news'
  | 'domains'
  | 'fediverse'
  | 'pages'

const SEARCH_TABS: { label: MessageKey; value: SearchTab }[] = [
  { label: 'extracted.components.commandSearchData.all_a52ace42', value: 'all' },
  { label: 'extracted.components.commandSearchData.topics_e22820fc', value: 'topics' },
  { label: 'extracted.components.commandSearchData.communities_c864f329', value: 'communities' },
  { label: 'shared.commandSearch.groups.people', value: 'people' },
  { label: 'shared.commandSearch.groups.sources', value: 'sources' },
  { label: 'shared.commandSearch.groups.lists', value: 'lists' },
  { label: 'extracted.components.commandSearchData.posts_a80811cf', value: 'posts' },
  { label: 'extracted.components.commandSearchData.news_69752f23', value: 'news' },
  { label: 'extracted.components.commandSearchData.domains_ced67718', value: 'domains' },
  {
    label: 'extracted.components.commandSearchData.fediverse_5b02ab9d',
    value: 'fediverse',
  },
  { label: 'extracted.components.commandSearchData.pages_9046da16', value: 'pages' },
]

export type SearchTabOption = (typeof SEARCH_TABS)[number]

export function getSearchTabs(
  featureFlags: Record<string, boolean>,
  isAuthenticated: boolean,
): SearchTabOption[] {
  return SEARCH_TABS.filter(({ value }) => {
    if (value === 'fediverse') return featureFlags.fediverse === true
    // The API returns people only to a signed-in viewer.
    if (value === 'people') return isAuthenticated
    return true
  })
}

export type PageShortcut = { label: MessageKey; href: string; dataPw: string }

/** Bound `t()` translator, as returned by `useTranslations()` / `getTranslations()`. */
export type Translator = ReturnType<typeof createTranslator>

import type { SearchResults } from './command-search-results'
export type {
  CommandSearchList,
  CommandSearchPerson,
  CommandSearchPost,
  CommandSearchSource,
  SearchResults,
} from './command-search-results'

export const EMPTY_RESULTS: SearchResults = {
  topics: [],
  posts: [],
  news: [],
  domains: [],
  communities: [],
  people: [],
  sources: [],
  lists: [],
  fediverse: [],
}

export async function searchByTab(
  q: string,
  tab: SearchTab,
  signal: AbortSignal,
): Promise<SearchResults> {
  switch (tab) {
    case 'topics':
      return searchTopicsOnly(q, signal)
    case 'communities':
      return searchCommunitiesOnly(q, signal)
    case 'people':
    case 'sources':
    case 'lists':
      return searchGroupOnly(tab, q, signal)
    case 'posts':
      return searchPostsOnly(q, signal)
    case 'news':
      return searchNewsOnly(q, signal)
    case 'domains':
      return searchDomainsOnly(q, signal)
    case 'fediverse':
      return searchFediverseOnly(q, signal)
    case 'pages':
    case 'all':
      return EMPTY_RESULTS
  }
}

export function getPostRoute(postType: string): string {
  const config = Object.values(postRouteConfigs).find(c =>
    c.postTypes?.includes(postType as PostType),
  )
  return config?.singularPath || 'post'
}

export function getMatchingShortcuts(
  t: Translator,
  q: string,
  isAdmin: boolean,
  isAuthenticated = false,
  featureFlags: Record<string, boolean> = {},
): PageShortcut[] {
  const trimmed = foldName(q.trim())
  if (!trimmed) return []

  const matches = DERIVED_PAGE_SHORTCUTS.filter(s => {
    // Bucket gate
    if (s.bucket === 'admin' && !isAdmin) return false
    if (s.bucket === 'authenticated' && !isAuthenticated && !isAdmin) return false
    // Feature-flag gate
    if (s.featureFlag && featureFlags[s.featureFlag] !== true) return false
    // Query match (label OR href)
    return foldName(t(s.label)).includes(trimmed) || s.href.toLowerCase().includes(trimmed)
  })
  // An exact title comes first, so entries that only contain the query cannot push it past the limit.
  const isExactTitle = (s: PageShortcut) => foldName(t(s.label)) === trimmed
  return [...matches.filter(isExactTitle), ...matches.filter(s => !isExactTitle(s))]
    .slice(0, 5)
    .map(({ label, href, dataPw }) => ({ label, href, dataPw }))
}
