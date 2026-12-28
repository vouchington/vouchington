import { beforeEach, describe, expect, it, vi } from 'vitest'
import { headers } from 'next/headers'
import { getPlans } from '@/lib/api/server/memberships'
import { getGlobalServerFeatureFlags } from '@/lib/feature-flags/server'
import { loadRootLayoutData } from './root-layout-data'

const { getCaptchaConfigMock, getContentLimitsMock, captureExceptionMock } = vi.hoisted(() => ({
  getCaptchaConfigMock: vi.fn<VitestLooseMock>(),
  getContentLimitsMock: vi.fn<VitestLooseMock>(),
  captureExceptionMock: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server/memberships'), () => ({ getPlans: vi.fn<VitestLooseMock>() }))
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
    vi.mocked(headers).mockResolvedValue(
      new Headers({ 'x-voucha-request-kind': 'cache-fill', 'x-pathname': '/explore' }),
    )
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
    }
    getContentLimitsMock.mockResolvedValue(limits)

    await expect(loadRootLayoutData()).resolves.toMatchObject({
      contentLimits: limits,
      alwaysApprove: true,
      publicDocumentReady: true,
    })
    expect(captureExceptionMock).not.toHaveBeenCalled()
  })

  it('rejects fallback flags even though an empty set of flags can be healthy', async () => {
    vi.mocked(getGlobalServerFeatureFlags).mockImplementationOnce(async onFailure => {
      onFailure?.()
      return {}
    })
    await expect(loadRootLayoutData()).resolves.toMatchObject({ publicDocumentReady: false })
  })

  it('keeps a failed plans catalog out of shared storage', async () => {
    vi.mocked(headers).mockResolvedValue(
      new Headers({ 'x-voucha-request-kind': 'cache-fill', 'x-pathname': '/plans' }),
    )
    vi.mocked(getPlans).mockRejectedValueOnce(new Error('catalog unavailable'))
    await expect(loadRootLayoutData()).resolves.toMatchObject({ publicDocumentReady: false })
  })

  it('keeps real verification enabled and reports a failed captcha read', async () => {
    const failure = new Error('captcha config unavailable')
    getCaptchaConfigMock.mockRejectedValue(failure)
    await expect(loadRootLayoutData()).resolves.toMatchObject({
      alwaysApprove: false,
      publicDocumentReady: false,
    })
    expect(captureExceptionMock).toHaveBeenCalledWith(failure)
  })

  it('degrades to no client-side caps and reports the error when the read fails', async () => {
    const failure = new Error('content limits unavailable')
    getContentLimitsMock.mockRejectedValue(failure)

    await expect(loadRootLayoutData()).resolves.toMatchObject({
      contentLimits: null,
      publicDocumentReady: false,
    })
    expect(captureExceptionMock).toHaveBeenCalledWith(failure)
  })
})
