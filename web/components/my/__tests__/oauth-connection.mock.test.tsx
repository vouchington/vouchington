import { useFreshAuthenticationMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock(import('@/components/my/use-fresh-authentication'), () => ({
  useFreshAuthentication: useFreshAuthenticationMock,
}))
import { render, screen } from '@testing-library/react'
import { OAuthConnection } from '../oauth-connection'

vi.mock(import('@/components/auth/oauth-login-button'), () => ({
  OAuthLoginButton: () => (
    <button
      type='button'
      data-pw='oauth-login-btn'
    >
      Connect
    </button>
  ),
}))

vi.mock(import('@/components/auth/oauth-provider-icons'), () => ({
  ProviderIcon: ({ provider }: { provider: string }) => <span>{provider}</span>,
}))

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { success: vi.fn<VitestLooseMock>(), error: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('sonner'),
)

vi.mock(import('@/lib/api/client'), () => ({
  connectOAuthAccount: vi.fn<VitestLooseMock>(),
  disconnectOAuthAccount: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/oauth-token-body'), () => ({
  tokenToBody: vi.fn<VitestLooseMock>(),
}))

const mockAccount = {
  id: 'oauth-1',
  name: 'Test User',
  email_address: 'tests+oauth-connection@voucha.ai',
}

describe('OAuthConnection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the provider heading', () => {
    render(
      <OAuthConnection
        provider='google'
        initialAccount={null}
      />,
    )
    expect(screen.getByRole('heading', { level: 2 })).toBeInTheDocument()
  })

  it('shows login button when disconnected', () => {
    render(
      <OAuthConnection
        provider='google'
        initialAccount={null}
      />,
    )
    expect(screen.getByTestId('oauth-login-btn')).toBeInTheDocument()
  })

  it('hides disconnected providers that are not backend configured', () => {
    const { container } = render(
      <OAuthConnection
        provider='github'
        initialAccount={null}
        providerConfigured={false}
      />,
    )

    expect((container.firstChild as HTMLElement).hidden).toBe(true)
    expect(screen.queryByTestId('oauth-login-btn')).toBeNull()
  })

  it('shows connected providers even when new connections are not backend configured', () => {
    const { container } = render(
      <OAuthConnection
        provider='github'
        initialAccount={mockAccount}
        providerConfigured={false}
      />,
    )

    expect((container.firstChild as HTMLElement).hidden).toBe(false)
    expect(screen.getByText('Test User')).toBeInTheDocument()
    expect(screen.getByText('Disconnect')).toBeInTheDocument()
  })

  it('heading has correct data-pw attribute', () => {
    const { container } = render(
      <OAuthConnection
        provider='google'
        initialAccount={null}
      />,
    )
    expect(
      container.querySelector('[data-pw="oauth-connection-google-heading"]'),
    ).toBeInTheDocument()
  })

  it('renders separator before content when separator prop is true', () => {
    const { container } = render(
      <OAuthConnection
        provider='google'
        initialAccount={null}
        separator
      />,
    )
    const separator = container.querySelector('[data-orientation="horizontal"]')
    expect(separator).not.toBeNull()
  })

  it('does not render separator when separator prop is false', () => {
    const { container } = render(
      <OAuthConnection
        provider='google'
        initialAccount={null}
      />,
    )
    const separator = container.querySelector('[data-orientation="horizontal"]')
    expect(separator).toBeNull()
  })
})
