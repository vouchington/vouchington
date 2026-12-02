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
