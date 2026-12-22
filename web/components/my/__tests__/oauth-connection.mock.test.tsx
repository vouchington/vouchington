import { ApiError } from '@vouchington/api-client'
import { connectOAuthAccount, disconnectOAuthAccount } from '@/lib/api/client'
import { toast } from 'sonner'
import { useFreshAuthenticationMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock(import('@/components/my/use-fresh-authentication'), () => ({
  useFreshAuthentication: useFreshAuthenticationMock,
}))
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { OAuthConnection } from '../oauth-connection'

vi.mock(import('@/components/auth/oauth-login-button'), () => ({
  OAuthLoginButton: ({ onToken }) => (
    <button
      type='button'
      onClick={() => onToken({ provider: 'google', credential: 'test' })}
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

  it('connects and disconnects the account', async () => {
    vi.mocked(connectOAuthAccount).mockResolvedValueOnce({ oauth_account: mockAccount })
    vi.mocked(disconnectOAuthAccount).mockResolvedValueOnce(undefined)
    render(
      <OAuthConnection
        provider='google'
        initialAccount={null}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByText('Test User')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeVisible()
    expect(disconnectOAuthAccount).toHaveBeenCalledWith('google', 'reauth-token')
  })

  it('hides a failed connection server response and lets the user try again', async () => {
    vi.mocked(connectOAuthAccount).mockRejectedValueOnce(new ApiError('database offline', 503))
    render(
      <OAuthConnection
        provider='google'
        initialAccount={null}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to connect Google account'),
    )
    expect(screen.getByRole('button', { name: 'Connect' })).toBeEnabled()
  })

  it('keeps the account and shows the reason when disconnect is refused', async () => {
    vi.mocked(disconnectOAuthAccount).mockRejectedValueOnce(
      new ApiError('Add another sign-in method first', 409),
    )
    render(
      <OAuthConnection
        provider='google'
        initialAccount={mockAccount}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Add another sign-in method first'),
    )
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeEnabled()
    expect(screen.getByText('Test User')).toBeVisible()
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
