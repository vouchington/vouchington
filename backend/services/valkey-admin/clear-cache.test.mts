import { describe, it, expect, afterEach, vi } from 'vitest'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { cacheValkeyClient } from '@data-stores/valkey/clients'
import { caches } from '@services/entity-cache/caches'
import { clearAllCaches, clearCacheGroup, getCacheGroups } from './clear-cache.mts'
import { CACHE_FLUSH_PREFIXES } from './flush-targets.mts'

const invalidateManyMock = vi.spyOn(ValkeyCache, 'invalidateMany')

describe('getCacheGroups', () => {
  it('returns all expected cache groups', () => {
    const groups = getCacheGroups()
    const names = groups.map(g => g.name)
    expect(names).toContain('users')
    expect(names).toContain('topics')
    expect(names).toContain('posts')
    expect(names).toContain('communities')
    expect(names).toContain('rss')
    expect(names).toContain('urls')
    expect(names).toContain('elections')
    expect(names).toContain('provenance')
    expect(groups).toHaveLength(8)
  })

  it('returns correct prefixes for users group', () => {
    const groups = getCacheGroups()
    const usersGroup = groups.find(g => g.name === 'users')
    expect(usersGroup!.prefixes).toEqual([
      'users_private',
      'users_public',
      'user_metrics',
      'user_metrics_owner',
      'markdown_admin',
      'profile_links',
      'public_bluesky_accounts',
      'prioritized_referral_links',
      'landing_page_analytics',
    ])
  })

  it('returns correct prefixes for posts group', () => {
    const groups = getCacheGroups()
    const postsGroup = groups.find(g => g.name === 'posts')
    expect(postsGroup!.prefixes).toEqual([
      'posts',
      'anonymous_post_snapshots',
      'post_metrics',
      'post_elections',
      'experience_series_membership',
      'post_hacker_news_urls',
    ])
  })

  it('covers every production entity cache exactly once', () => {
    expect(new Set(CACHE_FLUSH_PREFIXES).size).toBe(CACHE_FLUSH_PREFIXES.length)
    expect([...CACHE_FLUSH_PREFIXES].toSorted()).toEqual(
      [
        ...Object.keys(caches).map(key =>
          key === 'email_domain_validation' ? 'email-domain-validation' : key,
        ),
        'community-memberships-by-user',
        'community-moderators',
        'podcast_chapters',
        'prioritized_referral_links',
        'landing_page_analytics',
        'fediverse-search',
        'gemini_embedding_2_embeddings_search_embeddings',
      ].toSorted(),
    )
  })
})

describe('cache clearing', () => {
  afterEach(() => {
    invalidateManyMock.mockReset()
  })

  it('invalidates every prefix in one call for a selected group', async () => {
    invalidateManyMock.mockResolvedValue(undefined)

    await clearCacheGroup('users')

    expect(invalidateManyMock).toHaveBeenCalledTimes(1)
    expect(invalidateManyMock).toHaveBeenCalledWith(
      [
        'users_private',
        'users_public',
        'user_metrics',
        'user_metrics_owner',
        'markdown_admin',
        'profile_links',
        'public_bluesky_accounts',
        'prioritized_referral_links',
        'landing_page_analytics',
      ],
      cacheValkeyClient,
    )
  })

  it('flushes anonymous post snapshots with the posts group', async () => {
    invalidateManyMock.mockResolvedValue(undefined)

    await clearCacheGroup('posts')

    expect(invalidateManyMock).toHaveBeenCalledExactlyOnceWith(
      [
        'posts',
        'anonymous_post_snapshots',
        'post_metrics',
        'post_elections',
        'experience_series_membership',
        'post_hacker_news_urls',
      ],
      cacheValkeyClient,
    )
  })

  it('invalidates every configured prefix in one call for all groups', async () => {
    invalidateManyMock.mockResolvedValue(undefined)
    const prefixes = getCacheGroups().flatMap(group => group.prefixes)

    await clearAllCaches()

    expect(invalidateManyMock).toHaveBeenCalledTimes(1)
    expect(invalidateManyMock).toHaveBeenCalledWith(prefixes, cacheValkeyClient)
  })

  it('uses the versioned email-validation cache prefix for URL-group flushes', async () => {
    invalidateManyMock.mockResolvedValue(undefined)

    await clearCacheGroup('urls')

    expect(invalidateManyMock).toHaveBeenCalledWith(
      expect.arrayContaining(['email-domain-validation']),
      cacheValkeyClient,
    )
  })

  it('rejects an invalid cache group with status 400', async () => {
    await expect(clearCacheGroup('invalid')).rejects.toMatchObject({ status: 400 })
    expect(invalidateManyMock).not.toHaveBeenCalled()
  })

  it('reports and rethrows cache invalidation failures', async () => {
    const error = new Error('Valkey unavailable')
    invalidateManyMock.mockRejectedValue(error)

    await expect(clearCacheGroup('users')).rejects.toBe(error)
  })
})
