import { describe, expect, it, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import {
  ENTITY_RELATION_BLOCKED_HOSTNAME_GUARD_UNREGISTERED,
  ENTITY_RELATION_BOOKMARK_BLOOM_HANDLER_UNREGISTERED,
  ENTITY_RELATION_POST_RELATED_URLS_GUARD_UNREGISTERED,
  ENTITY_RELATION_REFERRAL_LINK_GUARD_UNREGISTERED,
} from '@modules/on-error/error-codes'
import {
  createBlockedHostnameGuardRegistry,
  type BlockedHostnameGuard,
} from './blocked-hostname-guard-registry.mts'
import {
  createBookmarkBloomHandlerRegistry,
  type BookmarkBloomHandler,
} from './bookmark-bloom-handler-registry.mts'
import {
  createPostRelatedUrlsGuardRegistry,
  type PostRelatedUrlsGuard,
} from './post-related-urls-guard-registry.mts'
import {
  createReferralLinkGuardRegistry,
  type ReferralLinkGuard,
} from './referral-link-guard-registry.mts'

function expectCodedError(fn: () => unknown, code: string) {
  let caughtError: unknown
  try {
    fn()
  } catch (err) {
    caughtError = err
  }
  expect(caughtError).toBeInstanceOf(Error)
  expect(caughtError).toMatchObject({ status: 500, code })
}

describe('entity-relations guard registries', () => {
  it('blocked-hostname getter throws a coded error when unregistered', () => {
    const registry = createBlockedHostnameGuardRegistry()
    expectCodedError(
      () => registry.getRegisteredBlockedHostnameGuard(),
      ENTITY_RELATION_BLOCKED_HOSTNAME_GUARD_UNREGISTERED,
    )
  })

  it('bookmark-bloom getter throws a coded error when unregistered', () => {
    const registry = createBookmarkBloomHandlerRegistry()
    expectCodedError(
      () => registry.getRegisteredBookmarkBloomHandler(),
      ENTITY_RELATION_BOOKMARK_BLOOM_HANDLER_UNREGISTERED,
    )
  })

  it('post-related-urls getter throws a coded error when unregistered', () => {
    const registry = createPostRelatedUrlsGuardRegistry()
    expectCodedError(
      () => registry.getRegisteredPostRelatedUrlsGuard(),
      ENTITY_RELATION_POST_RELATED_URLS_GUARD_UNREGISTERED,
    )
  })

  it('referral-link getter throws a coded error when unregistered', () => {
    const registry = createReferralLinkGuardRegistry()
    expectCodedError(
      () => registry.getRegisteredReferralLinkGuard(),
      ENTITY_RELATION_REFERRAL_LINK_GUARD_UNREGISTERED,
    )
  })

  it('executes and replaces an owned blocked-hostname callback without sharing registration', async () => {
    const registry = createBlockedHostnameGuardRegistry()
    const first = vi.fn<BlockedHostnameGuard>().mockResolvedValue(undefined)
    const replacement = vi.fn<BlockedHostnameGuard>().mockResolvedValue(undefined)
    registry.registerBlockedHostnameGuard(first)
    await registry.getRegisteredBlockedHostnameGuard()(['url-1'])
    registry.registerBlockedHostnameGuard(replacement)
    await registry.getRegisteredBlockedHostnameGuard()(['url-2'])
    expect(first.mock.calls).toEqual([[['url-1']]])
    expect(replacement.mock.calls).toEqual([[['url-2']]])
    expectCodedError(
      () => createBlockedHostnameGuardRegistry().getRegisteredBlockedHostnameGuard(),
      ENTITY_RELATION_BLOCKED_HOSTNAME_GUARD_UNREGISTERED,
    )
  })

  it('executes and replaces an owned bookmark callback without sharing registration', async () => {
    const registry = createBookmarkBloomHandlerRegistry()
    const first = vi.fn<BookmarkBloomHandler>().mockResolvedValue(undefined)
    const replacement = vi.fn<BookmarkBloomHandler>().mockResolvedValue(undefined)
    registry.registerBookmarkBloomHandler(first)
    await registry.getRegisteredBookmarkBloomHandler()('user-1', 'bookmarks', ['url-1'])
    registry.registerBookmarkBloomHandler(replacement)
    await registry.getRegisteredBookmarkBloomHandler()('user-2', 'bookmarks', ['url-2'])
    expect(first.mock.calls).toEqual([['user-1', 'bookmarks', ['url-1']]])
    expect(replacement.mock.calls).toEqual([['user-2', 'bookmarks', ['url-2']]])
    expectCodedError(
      () => createBookmarkBloomHandlerRegistry().getRegisteredBookmarkBloomHandler(),
      ENTITY_RELATION_BOOKMARK_BLOOM_HANDLER_UNREGISTERED,
    )
  })

  it('executes and replaces an owned post-related-urls callback without sharing registration', async () => {
    const registry = createPostRelatedUrlsGuardRegistry()
    const creator = await createTestUser()
    const options = {}
    const first = vi.fn<PostRelatedUrlsGuard>().mockResolvedValue(undefined)
    const replacement = vi.fn<PostRelatedUrlsGuard>().mockResolvedValue(undefined)
    registry.registerPostRelatedUrlsGuard(first)
    await registry.getRegisteredPostRelatedUrlsGuard()(creator, 'post-1', ['url-1'], options)
    registry.registerPostRelatedUrlsGuard(replacement)
    await registry.getRegisteredPostRelatedUrlsGuard()(creator, 'post-2', ['url-2'])
    expect(first.mock.calls).toEqual([[creator, 'post-1', ['url-1'], options]])
    expect(first.mock.calls[0]?.[3]).toBe(options)
    expect(replacement.mock.calls).toEqual([[creator, 'post-2', ['url-2']]])
    expectCodedError(
      () => createPostRelatedUrlsGuardRegistry().getRegisteredPostRelatedUrlsGuard(),
      ENTITY_RELATION_POST_RELATED_URLS_GUARD_UNREGISTERED,
    )
  })

  it('executes and replaces an owned referral-link callback without sharing registration', async () => {
    const registry = createReferralLinkGuardRegistry()
    const options = {}
    const first = vi.fn<ReferralLinkGuard>().mockResolvedValue(undefined)
    const replacement = vi.fn<ReferralLinkGuard>().mockResolvedValue(undefined)
    registry.registerReferralLinkGuard(first)
    await registry.getRegisteredReferralLinkGuard()(['url-1'], options)
    registry.registerReferralLinkGuard(replacement)
    await registry.getRegisteredReferralLinkGuard()(['url-2'])
    expect(first.mock.calls).toEqual([[['url-1'], options]])
    expect(first.mock.calls[0]?.[1]).toBe(options)
    expect(replacement.mock.calls).toEqual([[['url-2']]])
    expectCodedError(
      () => createReferralLinkGuardRegistry().getRegisteredReferralLinkGuard(),
      ENTITY_RELATION_REFERRAL_LINK_GUARD_UNREGISTERED,
    )
  })
})
