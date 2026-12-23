import { useFreshAuthenticationMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import { BlueskyConnection } from '../bluesky-connection'

const mocks = vi.hoisted(() => ({
  fediverseEnabled: vi.fn<() => boolean>(),
  requestAuthentication: vi.fn<() => Promise<string | null>>(),
  beginBlueskyAccountLink: vi.fn<VitestLooseMock>(),
  disconnectBlueskyAccount: vi.fn<VitestLooseMock>(),
  toastSuccess: vi.fn<VitestLooseMock>(),
  toastError: vi.fn<VitestLooseMock>(),
  locationAssign: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/components/my/use-fresh-authentication'), () => ({
  useFreshAuthentication: () => ({
    ...useFreshAuthenticationMock(),
    requestAuthentication: mocks.requestAuthentication,
  }),
}))
vi.mock(import('@/components/my/mfa-reauth-dialog'), () => ({
  MfaReauthDialog: () => <span hidden />,
}))

const mockNav = createNavMock()
const originalLocationHref = window.location.href
const originalWindowLocationDescriptor = Object.getOwnPropertyDescriptor(window, 'location')

vi.mock(import('sonner'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    toast: Object.assign(vi.fn<VitestLooseMock>(), actual.toast, {
      success: mocks.toastSuccess,
      error: mocks.toastError,
    }),
  }
})

vi.mock(import('@/lib/api/client'), () => ({
  beginBlueskyAccountLink: mocks.beginBlueskyAccountLink,
  disconnectBlueskyAccount: mocks.disconnectBlueskyAccount,
}))

vi.mock(import('@/lib/feature-flags/use-feature-flags'), () => ({
  useFeatureFlags: () => ({ fediverse: mocks.fediverseEnabled() }),
}))

const mockAccount = { did: 'did:plc:abc123xyz', handle: 'alice.bsky.social' }

function typeHandle(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Bluesky handle' }), {
    target: { value },
  })
}

describe('BlueskyConnection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
    mocks.fediverseEnabled.mockReturnValue(true)
    mocks.requestAuthentication.mockResolvedValue('reauth-token')
    window.history.replaceState(null, '', '/my/identity')
    setLocationAssign(mocks.locationAssign)
  })

  afterEach(() => {
    restoreLocationAssign()
    window.history.replaceState(null, '', originalLocationHref)
  })

  it('renders nothing when the fediverse flag is off', () => {
    mocks.fediverseEnabled.mockReturnValue(false)
    const { container } = render(<BlueskyConnection initialAccount={null} />)
    expect(container.firstChild).toBeNull()
  })

  it('can still disconnect a linked account when the fediverse flag is off', async () => {
    mocks.fediverseEnabled.mockReturnValue(false)
    mocks.disconnectBlueskyAccount.mockResolvedValue(undefined)
    const { container } = render(<BlueskyConnection initialAccount={mockAccount} />)

    fireEvent.click(screen.getByRole('button', { name: /disconnect/i }))

    await waitFor(() => expect(container.firstChild).toBeNull())
    expect(mocks.disconnectBlueskyAccount).toHaveBeenCalledExactlyOnceWith('reauth-token')
  })

  it('renders the heading when the flag is on', () => {
    render(<BlueskyConnection initialAccount={null} />)
    expect(screen.getByRole('heading', { level: 2, name: 'Bluesky' })).toBeInTheDocument()
    expect(document.querySelector('[data-pw="bluesky-connection-heading"]')).not.toBeNull()
  })

  it('owns its leading divider only while rendered', () => {
    render(<BlueskyConnection initialAccount={null} />)
    expect(document.querySelectorAll('[data-pw="separator"]')).toHaveLength(1)
  })

  it('shows a handle input and disabled connect button when disconnected', () => {
    render(<BlueskyConnection initialAccount={null} />)
    expect(document.querySelector('[data-pw="bluesky-connection-handle-input"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Connect' })).toHaveProperty('disabled', true)
  })

  it('enables the connect button once a handle is typed', () => {
    render(<BlueskyConnection initialAccount={null} />)
    typeHandle('alice.bsky.social')
    expect(screen.getByRole('button', { name: 'Connect' })).toHaveProperty('disabled', false)
  })

  it('does not start a link when fresh authentication is cancelled', async () => {
    mocks.requestAuthentication.mockResolvedValue(null)
    render(<BlueskyConnection initialAccount={null} />)
    typeHandle('alice.bsky.social')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    })
    expect(mocks.requestAuthentication).toHaveBeenCalledOnce()
    expect(mocks.beginBlueskyAccountLink).not.toHaveBeenCalled()
  })

  it('does not unlink when fresh authentication is cancelled', async () => {
    mocks.requestAuthentication.mockResolvedValue(null)
    render(<BlueskyConnection initialAccount={mockAccount} />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    })
    expect(mocks.requestAuthentication).toHaveBeenCalledOnce()
    expect(mocks.disconnectBlueskyAccount).not.toHaveBeenCalled()
  })

  it('redirects to the returned https authorization URL on submit', async () => {
    mocks.beginBlueskyAccountLink.mockResolvedValue({
      redirect_url: 'https://bsky.social/oauth/authorize?request_uri=abc',
    })
    render(<BlueskyConnection initialAccount={null} />)
    typeHandle('alice.bsky.social')
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))

    await waitFor(() => {
      expect(mocks.locationAssign).toHaveBeenCalledWith(
        'https://bsky.social/oauth/authorize?request_uri=abc',
      )
    })
    expect(mocks.beginBlueskyAccountLink).toHaveBeenCalledWith('alice.bsky.social', 'reauth-token')
  })

  it('blocks redirect and shows an error toast for a non-https redirect URL', async () => {
    mocks.beginBlueskyAccountLink.mockResolvedValue({ redirect_url: 'http://bsky.social/oauth' })
    render(<BlueskyConnection initialAccount={null} />)
    typeHandle('alice.bsky.social')
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        'Bluesky sign-in redirect URL is not secure. Please try again.',
      )
    })
    expect(mocks.locationAssign).not.toHaveBeenCalled()
  })

  it('shows an error toast when link-begin fails', async () => {
    mocks.beginBlueskyAccountLink.mockRejectedValue(new Error('boom'))
    render(<BlueskyConnection initialAccount={null} />)
    typeHandle('alice.bsky.social')
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith('Failed to start Bluesky sign-in')
    })
  })

  it('shows the handle and disconnect button when connected', () => {
    render(<BlueskyConnection initialAccount={mockAccount} />)
    expect(screen.getByText('alice.bsky.social')).toBeInTheDocument()
    expect(
      document.querySelector('[data-pw="bluesky-connection-disconnect-button"]'),
    ).not.toBeNull()
    expect(document.querySelector('[data-pw="bluesky-connection-handle-input"]')).toBeNull()
  })

  it('falls back to the DID when the handle has not resolved', () => {
    render(<BlueskyConnection initialAccount={{ did: 'did:plc:abc123xyz', handle: null }} />)
    expect(screen.getByText('did:plc:abc123xyz')).toBeInTheDocument()
  })

  it('disconnects and clears the account on click', async () => {
    mocks.disconnectBlueskyAccount.mockResolvedValue(undefined)
    render(<BlueskyConnection initialAccount={mockAccount} />)
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))

    await waitFor(() => {
      expect(mocks.toastSuccess).toHaveBeenCalledWith('Bluesky account disconnected')
    })
    expect(document.querySelector('[data-pw="bluesky-connection-handle-input"]')).not.toBeNull()
  })

  it('shows an error toast when disconnect fails', async () => {
    mocks.disconnectBlueskyAccount.mockRejectedValue(new Error('boom'))
    render(<BlueskyConnection initialAccount={mockAccount} />)
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith('Failed to disconnect Bluesky account')
    })
    expect(
      document.querySelector('[data-pw="bluesky-connection-disconnect-button"]'),
    ).not.toBeNull()
  })

  it('flashes a success toast and strips the query param after a successful callback redirect', async () => {
    mockNav.setSearchParams('bluesky=linked')
    render(<BlueskyConnection initialAccount={mockAccount} />)

    await waitFor(() => {
      expect(mocks.toastSuccess).toHaveBeenCalledWith('Bluesky account connected')
    })
    expect(mockNav.replace).toHaveBeenCalledWith('/my/identity', { scroll: false })
  })

  it('flashes a mapped error toast for a known bluesky_error code', async () => {
    mockNav.setSearchParams('bluesky_error=already_linked')
    render(<BlueskyConnection initialAccount={null} />)

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        'That Bluesky account is already linked to a different Vouchington account.',
      )
    })
  })

  it('explains that a suspended account was not connected', async () => {
    mockNav.setSearchParams('bluesky_error=account_suspended')
    render(<BlueskyConnection initialAccount={null} />)

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        'Your Vouchington account is suspended. Your Bluesky account was not connected.',
      )
    })
  })

  it('falls back to the unknown error message for an unrecognized bluesky_error code', async () => {
    mockNav.setSearchParams('bluesky_error=weird_code')
    render(<BlueskyConnection initialAccount={null} />)

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        'Failed to link your Bluesky account. Please try again.',
      )
    })
  })

  it('does not flash a toast when the flag is off, even with a callback query param', () => {
    mocks.fediverseEnabled.mockReturnValue(false)
    mockNav.setSearchParams('bluesky=linked')
    render(<BlueskyConnection initialAccount={null} />)
    expect(mocks.toastSuccess).not.toHaveBeenCalled()
  })
})

function setLocationAssign(implementation: typeof window.location.assign) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { pathname: window.location.pathname, assign: implementation },
  })
}

function restoreLocationAssign() {
  if (originalWindowLocationDescriptor) {
    Object.defineProperty(window, 'location', originalWindowLocationDescriptor)
  }
}
