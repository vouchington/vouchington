import { post, captureException } from '@/test-helpers/lib/api/checkout-requests'
import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const { getMyIdentityVerificationMock, getResolvedUiLocaleMock } = vi.hoisted(() => ({
  getMyIdentityVerificationMock: vi.fn<VitestLooseMock>(),
  getResolvedUiLocaleMock: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  usePathname: () => '/my/identity-verification',
}))

vi.mock(import('@/lib/api/server/my'), () => ({
  getMyIdentityVerification: getMyIdentityVerificationMock,
}))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: getResolvedUiLocaleMock,
}))
vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: async () => (key: string) => key,
}))
vi.mock(import('./identity-verification-content'), () => ({
  IdentityVerificationContent: ({
    verificationFee,
    verificationStatus,
  }: {
    verificationFee?: string
    verificationStatus: string
  }) => (
    <div data-testid='identity-verification-page-data'>
      {`${verificationStatus}|${verificationFee ?? ''}`}
    </div>
  ),
}))

import IdentityVerificationPage from './page'

describe('IdentityVerificationPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getResolvedUiLocaleMock.mockResolvedValue('en')
  })

  it.each([
    [503, 'identity_pending'],
    [429, 'identity_pending'],
    [503, 'payment_pending'],
    [429, 'payment_pending'],
    [422, 'payment_pending'],
  ] as const)(
    'keeps checkout retryable with stored status after %i (%s)',
    async (status, stored) => {
      const failure = new ApiError('Checkout unavailable', status)
      post.mockRejectedValueOnce(failure)
      getMyIdentityVerificationMock.mockResolvedValueOnce({ verification_status: stored })
      window.history.replaceState(
        null,
        '',
        '/my/identity-verification?checkout=success&session_id=cs_test_wait',
      )
      const loadPage = () =>
        IdentityVerificationPage({
          searchParams: Promise.resolve(
            Object.fromEntries(new URLSearchParams(window.location.search)),
          ),
        })
      const view = render(await loadPage())
      expect(captureException.mock.calls).toEqual(
        status === 503 ? [[failure, { tags: { flow: 'identity' } }]] : [],
      )
      expect(getMyIdentityVerificationMock).toHaveBeenCalledOnce()
      expect(screen.getByTestId('identity-verification-page-data')).toHaveTextContent(stored)
      expect(window.location.search).toBe('?checkout=success&session_id=cs_test_wait')
      view.unmount()
      post.mockResolvedValueOnce({ pending: false })
      getMyIdentityVerificationMock.mockResolvedValueOnce({
        verification_status: 'identity_pending',
      })
      render(await loadPage())
      expect(post).toHaveBeenCalledTimes(2)
      expect(screen.getByTestId('identity-verification-page-data')).toHaveTextContent(
        'identity_pending',
      )
      expect(window.location.search).toBe('')
    },
  )

  it('renders the shared settings header and passes verification state to the content', async () => {
    getMyIdentityVerificationMock.mockResolvedValue({
      verification_status: 'unverified',
      verification_provider: null,
      verification_completed_at: null,
      verified_badge_visible: true,
      public_verified_name_display: 'hidden',
    })

    render(await IdentityVerificationPage({ searchParams: Promise.resolve({}) }))

    expect(post).not.toHaveBeenCalled()
    expect(document.querySelector('[data-pw="settings-page-header"]')).toBeInTheDocument()
    expect(document.querySelector('[data-pw="settings-page-header-title"]')).toHaveTextContent(
      'extracted.identityVerification.page.identityVerification_11c4c9be',
    )
    expect(
      document.querySelector('[data-pw="settings-page-header-description"]'),
    ).toHaveTextContent(
      'extracted.identityVerification.page.verifyYourIdentityWithAGovernment_0b76ee2c',
    )
    expect(screen.getByTestId('identity-verification-page-data')).toHaveTextContent(/^unverified\|/)
  })
  it('confirms payment before reading the identity attempt', async () => {
    post.mockResolvedValueOnce({ pending: false })
    getMyIdentityVerificationMock.mockResolvedValueOnce({ verification_status: 'identity_pending' })
    render(
      await IdentityVerificationPage({
        searchParams: Promise.resolve({ checkout: 'success', session_id: 'cs_test_123' }),
      }),
    )
    expect(post).toHaveBeenCalledWith('/api/v1/my/checkout-confirmation', {
      flow: 'identity',
      session_id: 'cs_test_123',
    })
    expect(post).toHaveBeenCalledBefore(getMyIdentityVerificationMock)
    expect(screen.getByTestId('identity-verification-page-data')).toHaveTextContent(
      /^identity_pending\|/,
    )
  })
})
