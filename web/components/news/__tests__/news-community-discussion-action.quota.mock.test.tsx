import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { mockLucideReact } from '@/test-helpers/lucide-icons'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import onError from '@/lib/on-error'
import {
  createLinkedCommunityDiscussion,
  loadAvailableCommunities,
} from '../news-community-discussion-helpers'
import { NewsCommunityDiscussionAction } from '../news-community-discussion-action'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('lucide-react'), () =>
  mockLucideReact({
    Loader2: () => null,
    MessageSquare: () => null,
    MessageSquarePlus: () => null,
  }),
)

vi.mock(import('@/hooks/use-recaptcha-token'), () => ({
  useRecaptchaToken: () => ({ execute: vi.fn<VitestLooseMock>().mockResolvedValue('recaptcha') }),
}))

vi.mock(
  import('@/hooks/use-turnstile-token'),
  () =>
    ({
      useTurnstileToken: () => ({ token: 'turnstile', reset: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('@/hooks/use-turnstile-token'),
)

vi.mock(import('@/components/shared/turnstile-field'), () => ({
  TurnstileField: () => <div data-testid='turnstile-field' />,
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('../news-community-discussion-helpers'), async () => {
  const actual = await vi.importActual<typeof import('../news-community-discussion-helpers')>(
    '../news-community-discussion-helpers',
  )
  return {
    ...actual,
    createLinkedCommunityDiscussion: vi.fn<VitestLooseMock>(),
    loadAvailableCommunities: vi.fn<VitestLooseMock>(),
  }
})

vi.mock(import('@/components/shared/username-required-dialog'), () => ({
  UsernameRequiredDialog: ({ open, onUsernameSet }) => (
    <button
      hidden={!open}
      type='button'
      onClick={onUsernameSet}
    >
      Set username
    </button>
  ),
}))

const mockCreateLinkedCommunityDiscussion = vi.mocked(createLinkedCommunityDiscussion)
const mockLoadAvailableCommunities = vi.mocked(loadAvailableCommunities)
const mockOnError = vi.mocked(onError)

describe('NewsCommunityDiscussionAction — quota alert', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockLoadAvailableCommunities.mockResolvedValue([
      {
        id: 'community-1',
        name: 'Rewards',
        slug: 'rewards',
        visibility: 'public',
        post_approval_required_at: null,
      },
    ])
  })

  it('shows a failed retry after setting a username from the discussion menu', async () => {
    const retry =
      Promise.withResolvers<Awaited<ReturnType<typeof createLinkedCommunityDiscussion>>>()
    mockCreateLinkedCommunityDiscussion
      .mockRejectedValueOnce(new ApiError('Username required', 403, { code: 'IDENTITY_REQUIRED' }))
      .mockReturnValueOnce(retry.promise)
    render(
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <NewsCommunityDiscussionAction
            fixedCommunity={{
              id: 'community-1',
              name: 'Rewards',
              slug: 'rewards',
              visibility: 'public',
              post_approval_required_at: null,
            }}
            relatedUrls={[{ id: 'url-1', url: 'https://example.com/article' }]}
            variant='menu-item'
          />
        </DropdownMenuContent>
      </DropdownMenu>,
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Discuss in Rewards' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Start discussion' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Set username' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(dialog).toBeInTheDocument()
    retry.reject(
      new ApiError('Limit reached', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 1500,
      }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('You have reached the posting limit')
    expect(screen.getByRole('button', { name: 'Start discussion' })).toBeEnabled()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(dialog).not.toBeInTheDocument()
  })

  it('shows inline retry time and /plans link on 429 CONTRIBUTION_QUOTA_EXCEEDED without calling onError', async () => {
    mockCreateLinkedCommunityDiscussion.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 1_500,
        can_upgrade: true,
      }),
    )

    render(
      <NewsCommunityDiscussionAction
        relatedUrls={[{ id: 'url-1', url: 'https://example.com/article' }]}
        variant='button'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Discuss' }))
    await screen.findByText('Rewards')
    fireEvent.click(screen.getByRole('button', { name: 'Start discussion' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the posting limit. You can try again in 25 minutes.',
    )
    expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/plans')
    expect(mockOnError).not.toHaveBeenCalled()
  })
})
