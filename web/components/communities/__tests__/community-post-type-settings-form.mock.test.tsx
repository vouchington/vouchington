import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { updateCommunityPostTypeSettings } from '@/lib/api/client/communities'
import { makeCommunity, makeCommunityResponse } from '@/test-helpers/api-responses'
import { CommunityPostTypeSettingsForm } from '../community-post-type-settings-form'

const { mockReplace, mockRefresh, mockOnError, mockOnSuccess } = vi.hoisted(() => ({
  mockReplace: vi.fn<VitestLooseMock>(),
  mockRefresh: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))

interface MockCheckboxProps {
  checked: boolean
  'data-pw'?: string
  id?: string
  onCheckedChange: (checked: boolean) => void
}

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: mockRefresh, replace: mockReplace }),
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/client/communities'), () => ({
  updateCommunityPostTypeSettings: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: mockOnSuccess,
}))
vi.mock(
  import('@/components/ui/checkbox'),
  () =>
    ({
      Checkbox: ({ checked, id, onCheckedChange, 'data-pw': dataPw }: MockCheckboxProps) => (
        <input
          type='checkbox'
          id={id}
          aria-label={id}
          checked={checked}
          data-pw={dataPw}
          onChange={event => onCheckedChange(event.currentTarget.checked)}
        />
      ),
    }) as unknown as typeof import('@/components/ui/checkbox'),
)

const mockUpdateCommunityPostTypeSettings = vi.mocked(updateCommunityPostTypeSettings)

describe('CommunityPostTypeSettingsForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('saves the selected community post type flags', async () => {
    mockUpdateCommunityPostTypeSettings.mockResolvedValue(
      makeCommunityResponse({
        community: makeCommunity({
          id: 'community-1',
          slug: 'rewards',
          should_allow_review_posts: true,
          should_allow_experience_posts: false,
        }),
      }),
    )
    render(
      <CommunityPostTypeSettingsForm
        community={{
          id: 'community-1',
          slug: 'rewards',
          should_allow_review_posts: false,
          should_allow_experience_posts: true,
        }}
      />,
    )

    fireEvent.click(screen.getByLabelText('Allow reviews'))
    fireEvent.click(screen.getByText('Save Post Types'))

    await waitFor(() => {
      expect(mockUpdateCommunityPostTypeSettings).toHaveBeenCalledWith('community-1', {
        should_allow_review_posts: true,
      })
    })
    expect(mockOnSuccess).toHaveBeenCalledWith('Post type settings saved')
    expect(mockRefresh).toHaveBeenCalled()
    expect(screen.getByLabelText('Allow experiences')).not.toBeChecked()
    fireEvent.click(screen.getByLabelText('Allow experiences'))
    fireEvent.click(screen.getByText('Save Post Types'))
    await waitFor(() =>
      expect(mockUpdateCommunityPostTypeSettings).toHaveBeenNthCalledWith(2, 'community-1', {
        should_allow_experience_posts: true,
      }),
    )
    await waitFor(() => {
      expect(screen.getByText('Save Post Types')).not.toBeDisabled()
    })
  })

  it('follows the current slug from the save response without refreshing a reused slug', async () => {
    const community = makeCommunity({ slug: 'old', should_allow_review_posts: false })
    mockUpdateCommunityPostTypeSettings.mockResolvedValueOnce(
      makeCommunityResponse({
        community: { ...community, slug: 'new', should_allow_review_posts: true },
      }),
    )
    render(<CommunityPostTypeSettingsForm community={community} />)
    fireEvent.click(screen.getByLabelText('Allow reviews'))
    fireEvent.click(screen.getByText('Save Post Types'))
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/communities/new/settings/moderation', {
        scroll: false,
      }),
    )
    expect(mockUpdateCommunityPostTypeSettings).toHaveBeenCalledWith(community.id, {
      should_allow_review_posts: true,
    })
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('does not navigate back to moderation after the form closes', async () => {
    const saved =
      Promise.withResolvers<Awaited<ReturnType<typeof updateCommunityPostTypeSettings>>>()
    mockUpdateCommunityPostTypeSettings.mockReturnValueOnce(saved.promise)
    const community = makeCommunity({ slug: 'before', should_allow_review_posts: false })
    const { unmount } = render(<CommunityPostTypeSettingsForm community={community} />)
    fireEvent.click(screen.getByLabelText('Allow reviews'))
    fireEvent.click(screen.getByText('Save Post Types'))
    unmount()
    saved.resolve(
      makeCommunityResponse({
        community: { ...community, slug: 'after', should_allow_review_posts: true },
      }),
    )
    await waitFor(() => expect(mockOnSuccess).toHaveBeenCalledOnce())
    expect(mockReplace).not.toHaveBeenCalled()
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('reports save failures', async () => {
    const error = new Error('save failed')
    mockUpdateCommunityPostTypeSettings.mockRejectedValue(error)
    render(
      <CommunityPostTypeSettingsForm
        community={{
          id: 'community-1',
          slug: 'rewards',
          should_allow_review_posts: false,
          should_allow_experience_posts: false,
        }}
      />,
    )

    fireEvent.click(screen.getByText('Save Post Types'))

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalledWith(error, {
        fallback: 'Could not save post type settings.',
        tags: { form: 'community-post-type-settings' },
      })
    })
  })
})
