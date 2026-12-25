import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearRuntimePublicConfigForTest,
  setRuntimePublicConfigForTest,
} from '@/test-helpers/runtime-public-config'
import { FediverseFollowing } from '../fediverse-following'

const mocks = vi.hoisted(() => ({
  fediverseEnabled: vi.fn<() => boolean>(),
  updateMyUser: vi.fn<VitestLooseMock>(),
  onError: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/users'), async importOriginal => ({
  ...(await importOriginal()),
  updateMyUser: mocks.updateMyUser,
}))
vi.mock(import('@/lib/feature-flags/use-feature-flags'), () => ({
  useFeatureFlags: () => ({ fediverse: mocks.fediverseEnabled() }),
}))
vi.mock(import('@/lib/on-error'), async importOriginal => ({
  ...(await importOriginal()),
  default: mocks.onError,
  onSuccess: mocks.onSuccess,
}))

const alice = { id: 'user-1', username: 'alice', is_fediverse_federation_enabled: false }

describe('FediverseFollowing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setRuntimePublicConfigForTest({ siteHostname: 'staging.example' })
    mocks.fediverseEnabled.mockReturnValue(true)
    mocks.updateMyUser.mockResolvedValue({})
  })

  afterEach(clearRuntimePublicConfigForTest)

  it('renders nothing while the fediverse flag is off', () => {
    mocks.fediverseEnabled.mockReturnValue(false)
    const { container } = render(<FediverseFollowing user={alice} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('can still be turned off while the fediverse flag is off', async () => {
    mocks.fediverseEnabled.mockReturnValue(false)
    render(<FediverseFollowing user={{ ...alice, is_fediverse_federation_enabled: true }} />)

    fireEvent.click(screen.getByRole('switch'))

    await waitFor(() => expect(mocks.onSuccess).toHaveBeenCalledOnce())
    expect(mocks.updateMyUser).toHaveBeenCalledExactlyOnceWith('user-1', {
      is_fediverse_federation_enabled: false,
    })
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('is off by default, shows the address, and saves the opt-in', async () => {
    render(<FediverseFollowing user={alice} />)
    const toggle = screen.getByRole('switch')
    expect(toggle).not.toBeChecked()
    expect(screen.getByText('@alice@staging.example')).toBeVisible()

    fireEvent.click(toggle)

    await waitFor(() => expect(mocks.onSuccess).toHaveBeenCalledOnce())
    expect(mocks.updateMyUser).toHaveBeenCalledExactlyOnceWith('user-1', {
      is_fediverse_federation_enabled: true,
    })
    expect(toggle).toBeChecked()
  })

  it('returns to the saved value when saving fails', async () => {
    mocks.updateMyUser.mockRejectedValue(new Error('offline'))
    render(<FediverseFollowing user={{ ...alice, is_fediverse_federation_enabled: true }} />)

    fireEvent.click(screen.getByRole('switch'))

    await waitFor(() => expect(mocks.onError).toHaveBeenCalledOnce())
    expect(screen.getByRole('switch')).toBeChecked()
  })

  it('asks for a username before it can be turned on, and never blocks turning it off', () => {
    const { rerender } = render(<FediverseFollowing user={{ ...alice, username: null }} />)
    expect(screen.getByRole('switch')).toBeDisabled()
    expect(screen.getByText('Choose a username first.')).toBeVisible()

    rerender(<FediverseFollowing user={{ ...alice, username: 'alice2' }} />)
    expect(screen.getByRole('switch')).toBeEnabled()
    expect(screen.getByText('@alice2@staging.example')).toBeVisible()

    rerender(
      <FediverseFollowing
        user={{ id: 'user-1', username: null, is_fediverse_federation_enabled: true }}
      />,
    )
    expect(screen.getByRole('switch')).toBeEnabled()
  })
})
