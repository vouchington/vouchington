import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadRootLayoutData } from './root-layout-data'

const { getCaptchaConfigMock, getContentLimitsMock, captureExceptionMock } = vi.hoisted(() => ({
  getCaptchaConfigMock: vi.fn<VitestLooseMock>(),
  getContentLimitsMock: vi.fn<VitestLooseMock>(),
  captureExceptionMock: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server/captcha-config'), () => ({
  getCaptchaConfig: getCaptchaConfigMock,
}))
vi.mock(
  import('next/headers'),
  () => ({ headers: vi.fn<VitestLooseMock>().mockResolvedValue(new Headers()) }) as never,
)
vi.mock(import('@sentry/nextjs'), () => ({ captureException: captureExceptionMock }) as never)
vi.mock(import('@/lib/api/server/content-limits'), () => ({
  getContentLimits: getContentLimitsMock,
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
    getContentLimitsMock.mockReset().mockResolvedValue({})
    getCaptchaConfigMock.mockReset().mockResolvedValue({ always_approve: true })
    captureExceptionMock.mockReset()
  })

  it('returns the content limits the server read', async () => {
    const limits = {
      post_images_max: 4,
      post_markdown_max_length: 1_000,
      review_experience_links_max_items: 5,
      copyright_claimant_targets_max: 6,
      follower_distribution_recipients_max: 7,
      reader: { empty_page_limit: 5, inline_page_size: 10, compact_page_size: 25 },
    }
    getContentLimitsMock.mockResolvedValue(limits)

    await expect(loadRootLayoutData()).resolves.toMatchObject({
      contentLimits: limits,
      alwaysApprove: true,
    })
    expect(captureExceptionMock).not.toHaveBeenCalled()
  })

  it('keeps real verification enabled and reports a failed captcha read', async () => {
    const failure = new Error('captcha config unavailable')
    getCaptchaConfigMock.mockRejectedValue(failure)
    await expect(loadRootLayoutData()).resolves.toMatchObject({
      alwaysApprove: false,
    })
    expect(captureExceptionMock).toHaveBeenCalledWith(failure)
  })

  it('degrades to no client-side caps and reports the error when the read fails', async () => {
    const failure = new Error('content limits unavailable')
    getContentLimitsMock.mockRejectedValue(failure)

    await expect(loadRootLayoutData()).resolves.toMatchObject({
      contentLimits: null,
    })
    expect(captureExceptionMock).toHaveBeenCalledWith(failure)
  })
})
