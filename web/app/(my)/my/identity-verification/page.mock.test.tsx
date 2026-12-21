import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const post = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('@/lib/api/server/instance'), async importOriginal => ({
  ...(await importOriginal()),
  serverApi: {
    post,
  } as unknown as typeof import('@/lib/api/server/instance').serverApi,
}))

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
  it('renders the shared settings header and passes verification state to the content', async () => {
    getMyIdentityVerificationMock.mockResolvedValue({
      verification_status: 'unverified',
      verification_provider: null,
      verification_completed_at: null,
      verified_badge_visible: true,
      public_verified_name_display: 'hidden',
    })
    getResolvedUiLocaleMock.mockResolvedValue('en')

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
    getResolvedUiLocaleMock.mockResolvedValueOnce('en')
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
