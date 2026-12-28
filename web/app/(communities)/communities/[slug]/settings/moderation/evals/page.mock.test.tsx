import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetCommunity, mockGetCurrentUser, mockGetEvalWorkspace, mockNotFound, mockRedirect } =
  vi.hoisted(() => ({
    mockGetCommunity: vi.fn<VitestLooseMock>(),
    mockGetCurrentUser: vi.fn<VitestLooseMock>(),
    mockGetEvalWorkspace: vi.fn<VitestLooseMock>(),
    mockNotFound: vi.fn<VitestLooseMock>(() => {
      throw new Error('NEXT_NOT_FOUND')
    }),
    mockRedirect: vi.fn<VitestLooseMock>(() => {
      throw new Error('NEXT_REDIRECT')
    }),
  }))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      notFound: mockNotFound,
      redirect: mockRedirect,
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(import('@/lib/api/server'), () => ({ getCommunity: mockGetCommunity }))
vi.mock(import('@/lib/api/server/evals'), () => ({ getEvalWorkspace: mockGetEvalWorkspace }))
vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>((title?: string) => ({
    title,
    robots: { index: false },
  })),
}))
vi.mock(import('@/components/evals/workspace'), () => ({
  EvalWorkspace: () => <div>Eval workspace</div>,
}))

import ModeratorEvalsPage, { generateMetadata } from './page'
import { getTranslations } from '@/lib/i18n/get-translations'

describe('ModeratorEvalsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentUser.mockResolvedValue({ id: 'mod-1', roles: [] })
    mockGetCommunity.mockResolvedValue({
      community: { id: 'community-1', name: 'Rewards', slug: 'rewards' },
      membership: { role: 'moderator', removed_at: null },
    })
    mockGetEvalWorkspace.mockResolvedValue({ enabled: true })
  })

  it('renders an h2 heading so it does not duplicate the community layout h1', async () => {
    const t = await getTranslations()
    const heading = t('evals.heading')
    render(await ModeratorEvalsPage({ params: Promise.resolve({ slug: 'rewards' }) }))
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(heading)
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
  })

  it('titles metadata with the evals heading when authorized', async () => {
    const t = await getTranslations()
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'rewards' }) })
    expect(metadata.title).toBe(t('evals.heading'))
  })

  it('calls notFound when eval workspace is unavailable', async () => {
    mockGetEvalWorkspace.mockResolvedValue(null)
    await expect(
      ModeratorEvalsPage({ params: Promise.resolve({ slug: 'rewards' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND')
  })
})
