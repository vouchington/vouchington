import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeCommunityResponse } from '@/test-helpers/api-responses'
import { archiveCommunity, unarchiveCommunity, updateCommunity } from '@/lib/api/client'
import type { Community } from '@/types/api-responses'
import { CommunitySettingsForm } from '../community-settings-form'

const push = vi.fn<VitestLooseMock>()
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push, refresh: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client'), () => ({
  updateCommunity: vi.fn<VitestLooseMock>(),
  archiveCommunity: vi.fn<VitestLooseMock>(),
  unarchiveCommunity: vi.fn<VitestLooseMock>(),
}))

const mockUpdateCommunity = vi.mocked(updateCommunity)

const community = {
  id: 'community-1',
  name: 'My Community',
  slug: 'my-community',
  markdown: 'Original description',
  visibility: 'public',
  member_roster_visibility: 'public',
  post_approval_required_at: null,
  member_invites_allowed_at: null,
} as Community

describe('CommunitySettingsForm saves', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('sends only the changed settings, also after a refresh brings in newer ones', async () => {
    mockUpdateCommunity.mockResolvedValue(makeCommunityResponse({ community }))
    const { rerender } = render(<CommunitySettingsForm community={community} />)
    // Another tab made the community private, and this page refreshed with the old form still open.
    rerender(<CommunitySettingsForm community={{ ...community, visibility: 'private' }} />)

    const name = screen.getByLabelText('Community Name')
    fireEvent.change(name, { target: { value: 'Second name' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }))
    await waitFor(() =>
      expect(mockUpdateCommunity).toHaveBeenCalledExactlyOnceWith(community.id, {
        name: 'Second name',
      }),
    )

    await waitFor(() => expect(name).toBeEnabled())
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'New text' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }))
    await waitFor(() =>
      expect(mockUpdateCommunity).toHaveBeenLastCalledWith(community.id, {
        markdown: 'New text',
      }),
    )
  })

  it('shows the stored settings after a save, including ones another tab changed', async () => {
    mockUpdateCommunity.mockResolvedValue(
      makeCommunityResponse({
        community: { ...community, name: 'Second name', visibility: 'private' },
      }),
    )
    render(<CommunitySettingsForm community={community} />)
    const visibility = screen.getByRole('combobox', { name: 'Visibility' })
    expect(visibility).toHaveTextContent('Public')
    fireEvent.change(screen.getByLabelText('Community Name'), { target: { value: 'Second name' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }))

    await waitFor(() => expect(visibility).toHaveTextContent('Private'))
    expect(screen.getByLabelText('Community Name')).toHaveValue('Second name')
    expect(mockUpdateCommunity).toHaveBeenCalledExactlyOnceWith(community.id, {
      name: 'Second name',
    })
  })

  it('locks the fields during a save and keeps the text when it fails', async () => {
    const save = Promise.withResolvers<Awaited<ReturnType<typeof updateCommunity>>>()
    mockUpdateCommunity.mockReturnValueOnce(save.promise)
    render(<CommunitySettingsForm community={community} />)
    fireEvent.click(screen.getByRole('button', { name: 'Archive Community' }))
    const description = screen.getByLabelText('Description')
    fireEvent.change(description, { target: { value: 'New text' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }))

    await waitFor(() => expect(description).toBeDisabled())
    expect(screen.getByLabelText('Community Name')).toBeDisabled()
    const archive = screen.getByRole('button', { name: 'Confirm Archive' })
    expect(archive).toBeDisabled()
    expect(archive).not.toHaveAttribute('aria-busy')
    expect(screen.getByRole('button', { name: 'Saving...' })).toHaveAttribute('aria-busy', 'true')
    expect(archiveCommunity).not.toHaveBeenCalled()
    save.reject(new Error('Offline'))
    await waitFor(() => expect(description).toBeEnabled())
    expect(description).toHaveValue('New text')
  })

  it('disables Save without announcing a settings save during archive', async () => {
    const archive = Promise.withResolvers<Awaited<ReturnType<typeof archiveCommunity>>>()
    vi.mocked(archiveCommunity).mockReturnValueOnce(archive.promise)
    render(<CommunitySettingsForm community={community} />)
    fireEvent.click(screen.getByRole('button', { name: 'Archive Community' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Archive' }))
    const save = screen.getByRole('button', { name: 'Save Settings' })
    expect(save).toBeDisabled()
    expect(save).not.toHaveAttribute('aria-busy')
    expect(screen.getByRole('button', { name: 'Archiving...' })).toHaveAttribute(
      'aria-busy',
      'true',
    )
    archive.reject(new Error('Offline'))
    await waitFor(() => expect(save).toBeEnabled())
  })

  async function confirmRestore(choice: string) {
    vi.mocked(unarchiveCommunity).mockResolvedValueOnce({
      community: { ...community, slug: 'new-slug' },
    })
    render(
      <CommunitySettingsForm community={{ ...community, archived_at: '2026-01-01T00:00:00Z' }} />,
    )
    const name = screen.getByLabelText('Community Name')
    fireEvent.change(name, { target: { value: 'Draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Restore Community' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Restore' }))
    const action = await screen.findByRole('button', { name: choice })
    expect(push).not.toHaveBeenCalled()
    fireEvent.click(action)
    expect(unarchiveCommunity).toHaveBeenCalledTimes(1)
    return name
  }

  it('keeps a draft editable after restoring a renamed community', async () => {
    const name = await confirmRestore('Keep editing')
    expect(name).toBeEnabled()
    expect(name).toHaveValue('Draft')
    expect(screen.getByRole('button', { name: 'Archive Community' })).toBeEnabled()
    expect(push).not.toHaveBeenCalled()
  })

  it('leaves a draft only after the owner confirms navigation', async () => {
    await confirmRestore('Leave')
    expect(push).toHaveBeenCalledExactlyOnceWith('/communities/new-slug/settings')
  })
})
