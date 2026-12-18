import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadRootLayoutData } from './root-layout-data'

const { getContentLimitsMock, captureExceptionMock } = vi.hoisted(() => ({
  getContentLimitsMock: vi.fn<VitestLooseMock>(),
  captureExceptionMock: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/headers'), () => ({ headers: vi.fn<VitestLooseMock>() }) as never)
vi.mock(import('@sentry/nextjs'), () => ({ captureException: captureExceptionMock }) as never)
vi.mock(import('@/lib/api/server/content-limits'), () => ({
  getContentLimits: getContentLimitsMock,
}))
vi.mock(import('@/lib/api/server/hacker-news-config'), () => ({
  getHackerNewsConfig: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/feature-flags/server'), () => ({
  getGlobalServerFeatureFlags: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: vi.fn<VitestLooseMock>(),
}))

describe('loadRootLayoutData', () => {
  beforeEach(() => {
    getContentLimitsMock.mockReset()
    captureExceptionMock.mockReset()
  })

  it('returns the content limits the server read', async () => {
    const limits = {
      post_images_max: 4,
      review_experience_links_max_items: 5,
      copyright_claimant_targets_max: 6,
      follower_distribution_recipients_max: 7,
    }
    getContentLimitsMock.mockResolvedValue(limits)

    await expect(loadRootLayoutData()).resolves.toMatchObject({ contentLimits: limits })
    expect(captureExceptionMock).not.toHaveBeenCalled()
  })

  it('degrades to no client-side caps and reports the error when the read fails', async () => {
    const failure = new Error('content limits unavailable')
    getContentLimitsMock.mockRejectedValue(failure)

    await expect(loadRootLayoutData()).resolves.toMatchObject({ contentLimits: null })
    expect(captureExceptionMock).toHaveBeenCalledWith(failure)
  })
})
