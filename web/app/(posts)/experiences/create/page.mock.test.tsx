import '@/test-helpers/components/path-breadcrumbs.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createPostPageUser,
  registerCreatePostPageCases,
} from '@/test-helpers/app/create-post-page-cases'

const {
  mockGetCurrentUser,
  mockGetMyContributionStatus,
  mockGetMyFinancialProfile,
  mockGetMyExperienceSubjects,
  mockGetPost,
  mockGetTopic,
  mockRedirect,
  mockGetEligibleCommunityPostOptions,
  mockPostForm,
  mockHeaders,
} = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetMyContributionStatus: vi.fn<VitestLooseMock>(),
  mockGetMyFinancialProfile: vi.fn<VitestLooseMock>(),
  mockGetMyExperienceSubjects: vi.fn<VitestLooseMock>(),
  mockGetPost: vi.fn<VitestLooseMock>(),
  mockGetTopic: vi.fn<VitestLooseMock>(),
  mockRedirect: (path: string): never => {
    throw new Error(`redirect:${path}`)
  },
  mockGetEligibleCommunityPostOptions: vi.fn<VitestLooseMock>(),
  mockPostForm: vi.fn<VitestLooseMock>(() => <div data-testid='post-form'>post form</div>),
  mockHeaders: vi.fn<VitestLooseMock>().mockResolvedValue({ get: () => null }),
}))

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  redirect: mockRedirect,
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(import('next/headers'), () => ({ headers: mockHeaders }))
vi.mock(import('@/lib/api/server'), () => ({
  getMyFinancialProfile: mockGetMyFinancialProfile,
  getMyExperienceSubjects: mockGetMyExperienceSubjects,
  getMyContributionStatus: mockGetMyContributionStatus,
  getPost: mockGetPost,
  getTopic: mockGetTopic,
}))
vi.mock(import('@/components/posts/post-form'), () => ({
  PostForm: mockPostForm,
}))
vi.mock(import('@/components/posts/post-form/community-options'), () => ({
  getEligibleCommunityPostOptions: mockGetEligibleCommunityPostOptions,
}))
vi.mock(import('@/components/posts/contribution-gated-cta'), () => ({
  ContributionGatedCta: ({
    actionNoun,
    canUpgrade,
  }: {
    actionNoun?: string
    canUpgrade: boolean
  }) => (
    <div
      data-testid='contribution-gated-cta'
      data-can-upgrade={String(canUpgrade)}
    >
      {actionNoun}
    </div>
  ),
}))
vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}))
vi.mock(
  import('@/components/asides/posts-discovery-aside'),
  () =>
    ({
      PostsDiscoveryAside: () => null,
    }) as unknown as typeof import('@/components/asides/posts-discovery-aside'),
)
vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>(() => ({})),
}))

import CreateExperiencePage from './page'

describe('CreateExperiencePage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetMyFinancialProfile.mockResolvedValue({ financial_profile: null })
    mockGetMyExperienceSubjects.mockResolvedValue({
      results: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
    mockGetTopic.mockResolvedValue(null)
    mockGetEligibleCommunityPostOptions.mockResolvedValue({
      communityOptions: [],
      initialCommunitySlug: undefined,
    })
  })

  registerCreatePostPageCases({
    Page: CreateExperiencePage,
    postType: 'experience',
    actionNoun: 'share an experience',
    community: { id: 'community-1', name: 'Experiences', slug: 'experiences' },
    mockGetCurrentUser,
    mockGetMyContributionStatus,
    mockGetEligibleCommunityPostOptions,
    mockPostForm,
  })

  it('returns not found when the follow-up post is missing', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetPost.mockResolvedValueOnce(null)

    await expect(
      CreateExperiencePage({ searchParams: Promise.resolve({ follow_up_to: 'missing' }) }),
    ).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
  })

  it('propagates unexpected follow-up post lookup errors', async () => {
    const error = new Error('Post service unavailable')
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetPost.mockRejectedValueOnce(error)

    await expect(
      CreateExperiencePage({ searchParams: Promise.resolve({ follow_up_to: 'earlier-report' }) }),
    ).rejects.toBe(error)
  })

  it('opens a follow-up with the anchor anonymity when optional form data is unavailable', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetMyContributionStatus.mockResolvedValue({
      contribution_status: { allowed: true },
      admission: { allowed: true },
    })
    mockGetMyFinancialProfile.mockRejectedValueOnce(new Error('Profile unavailable'))
    mockGetTopic.mockRejectedValueOnce(new Error('Topic unavailable'))
    mockGetPost.mockResolvedValue({
      post: { id: 'anchor-id', can_add_experience_follow_up: true, is_anonymous: true },
      experience_subject: { individual_id: 'author-individual', name: null, is_self: true },
    })

    render(
      await CreateExperiencePage({
        searchParams: Promise.resolve({
          follow_up_to: 'earlier-report',
          topic_id: 'related-topic',
        }),
      }),
    )

    expect(mockGetPost).toHaveBeenCalledWith('earlier-report')
    expect(mockPostForm).toHaveBeenCalledWith(
      expect.objectContaining({
        experienceFollowUp: { id: 'anchor-id', isAnonymous: true },
        initialExperienceTopic: undefined,
        userFinancialProfile: null,
      }),
      undefined,
    )
  })

  it.each([
    ['university', 'university'],
    ['constructor', undefined],
  ])('passes the registered template for %s to the form', async (template, expected) => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetMyContributionStatus.mockResolvedValueOnce({
      contribution_status: { allowed: true },
      admission: { allowed: true },
    })
    render(await CreateExperiencePage({ searchParams: Promise.resolve({ template }) }))
    expect(mockPostForm).toHaveBeenCalledWith(
      expect.objectContaining({ initialExperienceTemplateKey: expected }),
      undefined,
    )
  })

  it('allows composing when the profile, member list and requested topic cannot load', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetMyContributionStatus.mockResolvedValueOnce({
      contribution_status: { allowed: true },
      admission: { allowed: true },
    })
    mockGetMyFinancialProfile.mockRejectedValueOnce(new Error('Profile unavailable'))
    mockGetMyExperienceSubjects.mockRejectedValueOnce(new Error('Members unavailable'))
    mockGetTopic.mockRejectedValueOnce(new Error('Topic unavailable'))

    render(await CreateExperiencePage({ searchParams: Promise.resolve({ topic_id: 'card-1' }) }))

    expect(mockGetTopic).toHaveBeenCalledWith('card-1')
    expect(mockPostForm).toHaveBeenCalledWith(
      expect.objectContaining({
        userFinancialProfile: null,
        initialFinancialProfileLoadFailed: true,
        experienceSubjectOptions: [],
        initialExperienceTopic: undefined,
      }),
      undefined,
    )
  })

  it.each([
    { awaiting: false, profile: { credit_score_range: '740-799' }, reads: 1 },
    { awaiting: true, profile: null, reads: 0 },
  ])(
    'reads a follow-up subject’s profile $reads times when awaiting access is $awaiting',
    async testCase => {
      mockGetCurrentUser.mockResolvedValue(createPostPageUser)
      mockGetMyContributionStatus.mockResolvedValueOnce({
        contribution_status: { allowed: true },
        admission: { allowed: true },
      })
      const subject = {
        individual_id: 'member-1',
        name: 'Casey',
        is_self: false,
        awaiting_financial_access: testCase.awaiting,
      }
      mockGetPost.mockResolvedValueOnce({
        post: { id: 'anchor-1', can_add_experience_follow_up: true, is_anonymous: true },
        experience_subject: subject,
      })
      mockGetMyFinancialProfile
        .mockReset()
        .mockResolvedValue({ financial_profile: { credit_score_range: '740-799' } })

      mockGetMyExperienceSubjects.mockClear()

      render(
        await CreateExperiencePage({ searchParams: Promise.resolve({ follow_up_to: 'anchor-1' }) }),
      )

      expect(mockGetMyFinancialProfile.mock.calls).toEqual(
        Array.from({ length: testCase.reads }, () => [{ subjectIndividualId: 'member-1' }]),
      )
      // The subject itself says whether they let the author into their financial profile.
      expect(mockGetMyExperienceSubjects).not.toHaveBeenCalled()
      expect(mockPostForm).toHaveBeenCalledWith(
        expect.objectContaining({
          experienceProfileSubject: subject,
          experienceSubjectOptions: undefined,
          experienceFollowUp: { id: 'anchor-1', isAnonymous: true },
          userFinancialProfile: testCase.profile,
          initialFinancialProfileLoadFailed: false,
        }),
        undefined,
      )
    },
  )

  it('does not open a follow-up for a cleared subject', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetPost.mockResolvedValueOnce({
      post: { id: 'anchor-1' },
      experience_subject: null,
    })

    await expect(
      CreateExperiencePage({ searchParams: Promise.resolve({ follow_up_to: 'anchor-1' }) }),
    ).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
    expect(mockGetMyFinancialProfile).not.toHaveBeenCalled()
  })
})

describe('read ordering', () => {
  it('starts the form reads before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue(createPostPageUser)
    mockGetMyExperienceSubjects.mockResolvedValue({ results: [] })
    mockGetMyFinancialProfile.mockResolvedValue(null)
    await renderWhileTranslationsPend(mockGetMyContributionStatus, () =>
      CreateExperiencePage({ searchParams: Promise.resolve({}) }),
    )

    expect(mockGetMyContributionStatus).toHaveBeenCalled()
  })
})
