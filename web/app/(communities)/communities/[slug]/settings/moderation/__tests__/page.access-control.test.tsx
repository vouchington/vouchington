import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, beforeEach } from 'vitest'
import {
  mockGetCurrentUser,
  mockIsModerationStaff,
  mockGetCommunity,
  mockNotFound,
  mockRedirect,
  makeUser,
  makeCommunityData,
  resetModerationPageMocks,
} from '@/test-helpers/components/community-moderation-page-fixtures'
import { resetCommunityModerationModmailMocks } from '@/test-helpers/components/community-moderation-modmail-test-helper'

import CommunityModerationPage, { generateMetadata } from '../page'

describe('CommunityModerationPage access control', () => {
  beforeEach(() => {
    resetModerationPageMocks()
    resetCommunityModerationModmailMocks()
  })

  it('redirects to /login when user is not logged in', async () => {
    mockGetCurrentUser.mockResolvedValue(null)

    await expect(
      CommunityModerationPage({
        params: Promise.resolve({ slug: 'test-community' }),
      }),
    ).rejects.toThrow('REDIRECT')
    expect(mockRedirect).toHaveBeenCalledWith('/login')
  })

  it('calls notFound when community is not found', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(null)
    mockIsModerationStaff.mockReturnValue(false)

    await expect(
      CommunityModerationPage({
        params: Promise.resolve({ slug: 'test-community' }),
      }),
    ).rejects.toThrow('NOT_FOUND')
    expect(mockNotFound).toHaveBeenCalled()
  })

  it('calls notFound when user is not moderation staff, owner, or moderator', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('member'))
    mockIsModerationStaff.mockReturnValue(false)

    await expect(
      CommunityModerationPage({
        params: Promise.resolve({ slug: 'test-community' }),
      }),
    ).rejects.toThrow('NOT_FOUND')
    expect(mockNotFound).toHaveBeenCalled()
  })

  it('calls notFound when membership role is removed', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator', '2026-01-01T00:00:00Z'))
    mockIsModerationStaff.mockReturnValue(false)

    await expect(
      CommunityModerationPage({
        params: Promise.resolve({ slug: 'test-community' }),
      }),
    ).rejects.toThrow('NOT_FOUND')
    expect(mockNotFound).toHaveBeenCalled()
  })

  it('allows a site moderator without community membership', async () => {
    mockGetCurrentUser.mockResolvedValue(makeUser())
    mockGetCommunity.mockResolvedValueOnce(makeCommunityData(null))
    mockIsModerationStaff.mockReturnValue(true)

    await expect(
      CommunityModerationPage({
        params: Promise.resolve({ slug: 'test-community' }),
      }),
    ).resolves.toBeTruthy()
    expect(mockNotFound).not.toHaveBeenCalled()
  })

  describe('tab title', () => {
    const params = { params: Promise.resolve({ slug: 'test-community' }) }

    it('names the moderation page for a community moderator', async () => {
      mockGetCurrentUser.mockResolvedValue(makeUser())
      mockGetCommunity.mockResolvedValueOnce(makeCommunityData('moderator'))
      mockIsModerationStaff.mockReturnValue(false)

      expect(await generateMetadata(params)).toMatchObject({ title: 'Moderation: Test Community' })
    })

    it('names the moderation page for a site moderator without community membership', async () => {
      mockGetCurrentUser.mockResolvedValue(makeUser())
      mockGetCommunity.mockResolvedValueOnce(makeCommunityData(null))
      mockIsModerationStaff.mockReturnValue(true)

      expect(await generateMetadata(params)).toMatchObject({ title: 'Moderation: Test Community' })
    })

    it('keeps the generic title for users the page answers with a 404', async () => {
      mockGetCurrentUser.mockResolvedValue(makeUser())
      mockGetCommunity.mockResolvedValueOnce(makeCommunityData('member'))
      mockIsModerationStaff.mockReturnValue(false)

      expect(await generateMetadata(params)).toEqual({})
    })
  })
})
