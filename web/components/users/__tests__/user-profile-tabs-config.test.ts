// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { UserMetrics } from '@/types/user-metrics'
import { getActiveTopLevelTab, getVisibleTopLevelTabs } from '../user-profile-tabs-config'

function tabHrefs(listsVisible?: Partial<UserMetrics['lists_visible']>) {
  const visible = listsVisible && {
    users_following: true,
    users_followers: true,
    topics_following: true,
    rss_feeds_following: true,
    communities_member: true,
    shares: true,
    vouched_links: true,
    ...listsVisible,
  }
  return Object.fromEntries(
    getVisibleTopLevelTabs('alice', visible).map(({ tab, href }) => [tab.name, href]),
  )
}

describe('getActiveTopLevelTab', () => {
  it.each([
    ['/user/alice', 'alice', 'about'],
    ['/user/alice/posts', 'alice', 'posts'],
    ['/user/alice/reviews', 'alice', 'posts'],
    ['/user/alice/discussions', 'alice', 'posts'],
    ['/user/alice/comments', 'alice', 'posts'],
    ['/user/alice/topics/following', 'alice', 'topics'],
    ['/user/alice/users/following', 'alice', 'friends'],
    ['/user/alice/users/followers', 'alice', 'friends'],
    ['/user/alice/rss-feeds/following', 'alice', 'sources'],
    ['/user/alice/communities/member', 'alice', 'communities'],
    ['/user/alice/referral-links', 'alice', 'referral-links'],
  ] as const)('%s → %s', (pathname, id, expected) => {
    expect(getActiveTopLevelTab(pathname, id)).toBe(expected)
  })

  it('does NOT match about when on a sub-route (exactMatch)', () => {
    expect(getActiveTopLevelTab('/user/alice/reviews', 'alice')).not.toBe('about')
  })

  it('defaults to about for unknown routes', () => {
    expect(getActiveTopLevelTab('/user/alice/unknown-section', 'alice')).toBe('about')
  })
})

describe('getVisibleTopLevelTabs', () => {
  it('opens the first page of every tab when every list is visible', () => {
    const everyTab = {
      about: '/user/alice',
      vouched: '/user/alice/vouched',
      shared: '/user/alice/shared',
      posts: '/user/alice/posts',
      topics: '/user/alice/topics/following',
      friends: '/user/alice/users/following',
      sources: '/user/alice/rss-feeds/following',
      communities: '/user/alice/communities/member',
      'referral-links': '/user/alice/referral-links',
    }
    expect(tabHrefs({})).toEqual(everyTab)
    expect(tabHrefs()).toEqual(everyTab)
  })

  it.each([
    ['topics', { topics_following: false }],
    ['vouched', { vouched_links: false }],
    ['shared', { shares: false }],
    ['friends', { users_following: false, users_followers: false }],
    ['sources', { rss_feeds_following: false }],
    ['communities', { communities_member: false }],
  ])('hides only the %s tab when the viewer cannot see its lists', (name, listsVisible) => {
    const hidden = Object.keys(tabHrefs()).filter(tab => !(tab in tabHrefs(listsVisible)))
    expect(hidden).toEqual([name])
  })

  it('opens followers from the friends tab when only the following list is hidden', () => {
    expect(tabHrefs({ users_following: false }).friends).toBe('/user/alice/users/followers')
  })
})
