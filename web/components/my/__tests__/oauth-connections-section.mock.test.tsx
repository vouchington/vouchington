import { useFreshAuthenticationMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('@/components/my/use-fresh-authentication'), () => ({
  useFreshAuthentication: useFreshAuthenticationMock,
}))
import { render, screen } from '@testing-library/react'
import { OAuthConnectionsSection } from '../oauth-connections-section'
import type { OAuthAccountInfo, OAuthProvider } from '@/types/user'
import {
  clearRuntimePublicConfigForTest,
  setRuntimePublicConfigForTest,
} from '@/test-helpers/runtime-public-config'

const mockGetConfiguredOAuthProviders = vi.hoisted(() =>
  vi.fn<VitestLooseMock>().mockResolvedValue({ providers: [] }),
)

vi.mock(import('@/components/auth/oauth-login-button'), () => ({
  OAuthLoginButton: ({
    provider,
    broker,
  }: {
    provider: OAuthProvider
    broker?: { purpose: string }
  }) => (
    <button
      type='button'
      data-broker-purpose={broker?.purpose}
    >{`Connect ${provider}`}</button>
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
  getConfiguredOAuthProviders: mockGetConfiguredOAuthProviders,
}))

vi.mock(import('@/lib/auth/oauth-token-body'), () => ({
  tokenToBody: vi.fn<VitestLooseMock>(),
}))

const emptyAccounts: Record<OAuthProvider, OAuthAccountInfo | null> = {
  facebook: null,
  apple: null,
  google: null,
  x: null,
  linkedin: null,
  microsoft: null,
  github: null,
}

const mockAccount: OAuthAccountInfo = {
  id: 'github-account',
  name: 'GitHub User',
  email_address: 'tests+github@voucha.ai',
}

describe('OAuthConnectionsSection', () => {
  beforeEach(() => {
    mockGetConfiguredOAuthProviders.mockReset()
    mockGetConfiguredOAuthProviders.mockResolvedValue({ providers: [] })
  })

  afterEach(() => {
    clearRuntimePublicConfigForTest()
  })

  it('shows connect rows only when runtime public config and backend readiness both include the provider', async () => {
    setRuntimePublicConfigForTest({
      facebookAppId: 'test-facebook-app-id',
      githubClientId: 'test-github-client-id',
    })
    mockGetConfiguredOAuthProviders.mockResolvedValue({ providers: ['github'] })

    render(<OAuthConnectionsSection accounts={emptyAccounts} />)

    expect(await screen.findByRole('button', { name: 'Connect github' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Connect facebook' })).toBeNull()
  })

  it('renders no visible divider when no provider is configured or linked', () => {
    const { container } = render(<OAuthConnectionsSection accounts={emptyAccounts} />)

    const separators = [...container.querySelectorAll('[data-pw="separator"]')]
    expect(separators.filter(separator => !separator.closest('[hidden]'))).toHaveLength(0)
  })

  it('renders one leading divider for a single linked provider', () => {
    const { container } = render(
      <OAuthConnectionsSection accounts={{ ...emptyAccounts, github: mockAccount }} />,
    )

    const separators = [...container.querySelectorAll('[data-pw="separator"]')]
    expect(separators.filter(separator => !separator.closest('[hidden]'))).toHaveLength(1)
  })

  it('keeps connected accounts visible when new connections for that provider are unavailable', () => {
    setRuntimePublicConfigForTest({ githubClientId: 'test-github-client-id' })
    mockGetConfiguredOAuthProviders.mockResolvedValue({ providers: [] })

    render(
      <OAuthConnectionsSection
        accounts={{
          ...emptyAccounts,
          github: mockAccount,
        }}
      />,
    )

    expect(screen.getByText('GitHub User')).toBeInTheDocument()
    expect(screen.getByText('Disconnect')).toBeInTheDocument()
  })

  it('offers LinkedIn broker connection without a public client ID when backend web mode is enabled', async () => {
    mockGetConfiguredOAuthProviders.mockResolvedValue({
      providers: ['linkedin'],
      broker_capabilities: {
        linkedin: {
          version: 1,
          modes: { web: true, native: false },
          purposes: ['authenticate', 'connect'],
        },
      },
    })

    render(<OAuthConnectionsSection accounts={emptyAccounts} />)

    expect(await screen.findByRole('button', { name: 'Connect linkedin' })).toHaveAttribute(
      'data-broker-purpose',
      'connect',
    )
  })

  it('uses the advertised Microsoft web broker without exposing a browser client ID', async () => {
    mockGetConfiguredOAuthProviders.mockResolvedValue({
      providers: ['microsoft'],
      broker_capabilities: {
        microsoft: {
          version: 1,
          modes: { web: true, native: false },
          purposes: ['authenticate', 'connect'],
        },
      },
    })

    render(<OAuthConnectionsSection accounts={emptyAccounts} />)

    expect(await screen.findByRole('button', { name: 'Connect microsoft' })).toHaveAttribute(
      'data-broker-purpose',
      'connect',
    )
  })
})
