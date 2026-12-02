import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, it, type Mock } from 'vitest'

export const createPostPageUser = { id: 'user-1', roles: [] as string[] }

const createPostPageAllowedStatus = {
  contribution_status: { allowed: true },
  admission: { allowed: true },
  can_upgrade: true,
}

export const createPostPageEmptySearchParams: Promise<Record<string, string>> = Promise.resolve({})

const gatedStatus = {
  contribution_status: { allowed: false, reason: 'account_too_new' },
  admission: { allowed: true },
  can_upgrade: true,
}

type CreatePage = (props: { searchParams: Promise<Record<string, string>> }) => Promise<ReactNode>

export function registerCreatePostPageCases(options: {
  Page: CreatePage
  postType: string
  actionNoun: string
  community: { id: string; name: string; slug: string }
  mockGetCurrentUser: Mock
  mockGetMyContributionStatus: Mock
  mockGetEligibleCommunityPostOptions: Mock
  mockPostForm: Mock
}): void {
  const {
    Page,
    postType,
    actionNoun,
    community,
    mockGetCurrentUser,
    mockGetMyContributionStatus,
    mockGetEligibleCommunityPostOptions,
    mockPostForm,
  } = options

  it('redirects to /login when unauthenticated', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    mockGetMyContributionStatus.mockResolvedValue(createPostPageAllowedStatus)
    await expect(Page({ searchParams: createPostPageEmptySearchParams })).rejects.toThrow(
      'redirect:/login',
    )
  })

  it('renders post form when contribution is allowed', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetMyContributionStatus.mockResolvedValue(createPostPageAllowedStatus)
    const result = await Page({ searchParams: createPostPageEmptySearchParams })
    render(result)
    expect(screen.getByTestId('post-form')).toBeInTheDocument()
    expect(screen.queryByTestId('contribution-gated-cta')).toBeNull()
  })

  it('passes eligible community options and initial community slug to the post form', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetMyContributionStatus.mockResolvedValue(createPostPageAllowedStatus)
    mockGetEligibleCommunityPostOptions.mockResolvedValue({
      communityOptions: [community],
      initialCommunitySlug: community.slug,
    })
    const result = await Page({
      searchParams: Promise.resolve({ community: community.slug }),
    })
    render(result)

    expect(mockGetEligibleCommunityPostOptions).toHaveBeenCalledWith(postType, community.slug)
    expect(mockPostForm).toHaveBeenCalledWith(
      expect.objectContaining({
        postType,
        communityOptions: [community],
        initialCommunitySlug: community.slug,
      }),
      undefined,
    )
  })

  it('renders CTA and hides form when account_too_new', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetMyContributionStatus.mockResolvedValue(gatedStatus)
    const result = await Page({ searchParams: createPostPageEmptySearchParams })
    render(result)
    const cta = screen.getByTestId('contribution-gated-cta')
    expect(cta).toBeInTheDocument()
    expect(cta).toHaveAttribute('data-can-upgrade', 'true')
    expect(screen.queryByTestId('post-form')).toBeNull()
    expect(screen.getByText(actionNoun)).toBeInTheDocument()
  })

  it('renders CTA and hides form when email_verification_required', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetMyContributionStatus.mockResolvedValue({
      contribution_status: { allowed: false, reason: 'email_verification_required' },
      admission: { allowed: true },
      can_upgrade: false,
    })
    const result = await Page({ searchParams: createPostPageEmptySearchParams })
    render(result)
    const cta = screen.getByTestId('contribution-gated-cta')
    expect(cta).toBeInTheDocument()
    expect(cta).toHaveAttribute('data-can-upgrade', 'false')
    expect(screen.queryByTestId('post-form')).toBeNull()
  })

  it('renders form when getMyContributionStatus fails', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetMyContributionStatus.mockRejectedValue(new Error('API error'))
    const result = await Page({ searchParams: createPostPageEmptySearchParams })
    render(result)
    expect(screen.getByTestId('post-form')).toBeInTheDocument()
    expect(screen.queryByTestId('contribution-gated-cta')).toBeNull()
  })
}
