import type { MessageKey } from '@ts-shared/ui-messages'
import { createUserPathname } from '@/lib/links/entity-href'
import { isActivePath } from '@/lib/utils/path'
import type { UserMetrics } from '@/types/user-metrics'

export type TopLevelTabName =
  | 'about'
  | 'posts'
  | 'shared'
  | 'vouched'
  | 'topics'
  | 'friends'
  | 'sources'
  | 'communities'
  | 'referral-links'

type ListKey = keyof UserMetrics['lists_visible']

interface TopLevelTabConfig {
  name: TopLevelTabName
  label: MessageKey
  /** Pages the tab can open, first choice first. The tab is hidden when the viewer can see none. */
  targets: { suffix?: string; list?: ListKey }[]
  routePrefixes: (usernameOrId: string) => string[]
  /** When true, pathname must equal the prefix exactly (no sub-paths). */
  exactMatch?: boolean
}

const TOP_LEVEL_TABS: TopLevelTabConfig[] = [
  {
    name: 'about',
    label: 'extracted.users.userProfileTabsConfig.about_4efca0d1',
    targets: [{}],
    routePrefixes: id => [createUserPathname(id)],
    exactMatch: true,
  },
  {
    name: 'posts',
    label: 'extracted.users.userProfileTabsConfig.posts_a80811cf',
    targets: [{ suffix: '/posts' }],
    routePrefixes: id =>
      ['/posts', '/discussions', '/reviews', '/comments'].map(s => createUserPathname(id, s)),
  },
  {
    name: 'vouched',
    label: 'shared.webSearch.vouch.list',
    targets: [{ suffix: '/vouched', list: 'vouched_links' }],
    routePrefixes: id => [createUserPathname(id, '/vouched')],
  },
  {
    name: 'shared',
    label: 'shared.profile.shares',
    targets: [{ suffix: '/shared', list: 'shares' }],
    routePrefixes: id => [createUserPathname(id, '/shared')],
  },
  {
    name: 'topics',
    label: 'extracted.users.userProfileTabsConfig.topics_e22820fc',
    targets: [{ suffix: '/topics/following', list: 'topics_following' }],
    routePrefixes: id => [createUserPathname(id, '/topics')],
  },
  {
    name: 'friends',
    label: 'extracted.users.userProfileTabsConfig.friends_bd104d1b',
    targets: [
      { suffix: '/users/following', list: 'users_following' },
      { suffix: '/users/followers', list: 'users_followers' },
    ],
    routePrefixes: id => [createUserPathname(id, '/users')],
  },
  {
    name: 'sources',
    label: 'extracted.users.userProfileTabsConfig.sources_caf85b08',
    targets: [{ suffix: '/rss-feeds/following', list: 'rss_feeds_following' }],
    routePrefixes: id => [createUserPathname(id, '/rss-feeds')],
  },
  {
    name: 'communities',
    label: 'extracted.users.userProfileTabsConfig.communities_c864f329',
    targets: [{ suffix: '/communities/member', list: 'communities_member' }],
    routePrefixes: id => [createUserPathname(id, '/communities')],
  },
  {
    name: 'referral-links',
    label: 'extracted.landingPagesManager.itemPickerFields.referralLinks_fcbca63d',
    targets: [{ suffix: '/referral-links' }],
    routePrefixes: id => [createUserPathname(id, '/referral-links')],
  },
]

export function getVisibleTopLevelTabs(
  usernameOrId: string,
  listsVisible?: UserMetrics['lists_visible'],
): { tab: TopLevelTabConfig; href: string }[] {
  return TOP_LEVEL_TABS.flatMap(tab => {
    const target = tab.targets.find(({ list }) => !list || !listsVisible || listsVisible[list])
    return target ? [{ tab, href: createUserPathname(usernameOrId, target.suffix) }] : []
  })
}

export function getActiveTopLevelTab(pathname: string, usernameOrId: string): TopLevelTabName {
  // Use the segment from the actual URL path to avoid mismatches when the URL uses a
  // UUID but usernameOrId is a username (or vice versa).
  const pathSegment = pathname.split('/')[2] ?? usernameOrId
  for (const tab of TOP_LEVEL_TABS) {
    const prefixes = tab.routePrefixes(pathSegment)
    const isActive = tab.exactMatch
      ? prefixes.some(prefix => pathname === prefix)
      : prefixes.some(prefix => isActivePath(pathname, prefix))
    if (isActive) return tab.name
  }
  return 'about'
}
