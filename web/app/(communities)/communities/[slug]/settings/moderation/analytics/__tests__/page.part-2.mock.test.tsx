import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import {
  dashboardMock,
  featureFlagMock,
  getCommunityMock,
  getCommunityModerationAnalyticsMock,
  getCommunityModerationTransparencyMock,
  getCurrentUserMock,
  makeCommunityData,
  makeUser,
  notFoundMock,
  redirectMock,
  renderModerationAnalyticsPage,
  resetModerationAnalyticsPageMocks,
  transparencyPanelMock,
} from '@/test-helpers/app/communities/community-moderation-analytics-page.mock-support'
import { generateMetadata } from '../page'

vi.mock(import('@/components/admin/moderation-analytics/moderation-analytics-dashboard'), () => ({
  default: dashboardMock,
}))

describe('CommunityModerationAnalyticsPage site moderator fallback', () => {
  beforeEach(() => {
    resetModerationAnalyticsPageMocks()
  })

  it('reads and shows no transparency while moderation transparency is off', async () => {
    featureFlagMock.mockResolvedValue(false)

    render(await renderModerationAnalyticsPage({}))

    expect(dashboardMock).toHaveBeenCalled()
    expect(getCommunityModerationTransparencyMock).not.toHaveBeenCalled()
    expect(transparencyPanelMock).not.toHaveBeenCalled()

    getCommunityMock.mockResolvedValue(makeCommunityData('member'))
    await expect(renderModerationAnalyticsPage({})).rejects.toThrow('NOT_FOUND')
  })

  it('allows site moderators and defaults invalid ranges', async () => {
    getCurrentUserMock.mockResolvedValue(makeUser(['moderator']))
    getCommunityMock.mockResolvedValueOnce(null)

    render(await renderModerationAnalyticsPage({ range: 'not-a-range' }))

    expect(getCommunityModerationAnalyticsMock).toHaveBeenCalledWith('test-community', {
      range: '30d',
    })
    expect(dashboardMock).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.stringContaining('test-community moderation queue'),
      }),
      undefined,
    )
  })

  it('returns not found when analytics authorization fails for site moderators', async () => {
    getCurrentUserMock.mockResolvedValue(makeUser(['moderator']))
    getCommunityMock.mockResolvedValueOnce(null)
    getCommunityModerationAnalyticsMock.mockRejectedValueOnce(new ApiError('Not found', 404))

    await expect(renderModerationAnalyticsPage()).rejects.toThrow('NOT_FOUND')
    expect(notFoundMock).toHaveBeenCalled()
  })

  it('keeps site-staff raw analytics and renders the paid lock after a transparency 403', async () => {
    getCurrentUserMock.mockResolvedValue(makeUser(['moderator']))
    getCommunityMock.mockResolvedValueOnce(null)
    getCommunityModerationTransparencyMock.mockRejectedValueOnce(new ApiError('Forbidden', 403))

    render(await renderModerationAnalyticsPage())

    expect(screen.getByTestId('dashboard')).toBeInTheDocument()
    expect(transparencyPanelMock).toHaveBeenCalledWith(
      expect.objectContaining({ transparency: null }),
      undefined,
    )
  })

  it('denies raw analytics after a community moderator loses transparency access', async () => {
    getCommunityModerationTransparencyMock.mockRejectedValueOnce(new ApiError('Forbidden', 403))

    await expect(renderModerationAnalyticsPage()).rejects.toThrow('NOT_FOUND')

    expect(notFoundMock).toHaveBeenCalled()
    expect(dashboardMock).not.toHaveBeenCalled()
    expect(transparencyPanelMock).not.toHaveBeenCalled()
  })

  it('redirects when supplementary transparency reports that the session expired', async () => {
    getCommunityModerationTransparencyMock.mockRejectedValueOnce(
      new ApiError('Unauthenticated', 401),
    )

    await expect(renderModerationAnalyticsPage({ range: '7d' })).rejects.toThrow('REDIRECT')

    expect(redirectMock).toHaveBeenCalledWith(
      '/login?next=%2Fcommunities%2Ftest-community%2Fsettings%2Fmoderation%2Fanalytics%3Frange%3D7d',
    )
    expect(dashboardMock).not.toHaveBeenCalled()
    expect(transparencyPanelMock).not.toHaveBeenCalled()
  })

  it('redirects when raw analytics reports that the session expired', async () => {
    getCommunityModerationAnalyticsMock.mockRejectedValueOnce(new ApiError('Unauthenticated', 401))
    getCommunityModerationTransparencyMock.mockRejectedValueOnce(new ApiError('Forbidden', 403))

    await expect(renderModerationAnalyticsPage({ range: '7d' })).rejects.toThrow('REDIRECT')

    expect(redirectMock).toHaveBeenCalledWith(
      '/login?next=%2Fcommunities%2Ftest-community%2Fsettings%2Fmoderation%2Fanalytics%3Frange%3D7d',
    )
    expect(dashboardMock).not.toHaveBeenCalled()
  })

  it('creates community metadata and returns empty metadata for missing communities', async () => {
    await expect(
      generateMetadata({
        params: Promise.resolve({ slug: 'test-community' }),
        searchParams: Promise.resolve({}),
      }),
    ).resolves.toEqual({ title: 'Moderation Analytics: Test Community' })

    getCommunityMock.mockResolvedValueOnce(null)
    await expect(
      generateMetadata({
        params: Promise.resolve({ slug: 'missing' }),
        searchParams: Promise.resolve({}),
      }),
    ).resolves.toEqual({})
  })
})
