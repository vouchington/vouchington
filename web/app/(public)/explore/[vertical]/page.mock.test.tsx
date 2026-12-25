import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { findExperienceTemplateForGuide } from '@ts-shared/experiences'
import { defaultTranslator } from '@/test-helpers/i18n/default-translator'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getPosts } from '@/lib/api/server/posts'
import type { PostsResponseBody } from '@/types/api-responses'
import ExperiencesPage from '../../../(posts)/experiences/page'
import ExperienceLandingPage, { generateMetadata } from './page'

vi.mock(import('@ts-shared/experiences'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    findExperienceTemplateForGuide: vi.fn<typeof findExperienceTemplateForGuide>(
      actual.findExperienceTemplateForGuide,
    ),
  }
})

vi.mock(import('@/lib/api/server/posts'), async importOriginal => ({
  ...(await importOriginal()),
  getPosts: vi.fn<typeof getPosts>(),
}))

vi.mock(import('@/lib/i18n/use-translations'), async importOriginal => ({
  ...(await importOriginal()),
  useTranslations: () => defaultTranslator,
}))

vi.mock(import('@/components/posts/post-list-page'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    PostListPage: (({
      beforePosts,
      experienceTemplate,
    }: Parameters<typeof actual.PostListPage>[0]) => (
      <section aria-label={experienceTemplate ?? 'every template'}>{beforePosts}</section>
    )) as unknown as typeof actual.PostListPage,
  }
})

const page = (posts: { id: string; title: string }[], hidden: string[] = []) =>
  ({
    results: posts.map(({ id }) => ({ id })),
    posts: Object.fromEntries(
      posts.map(post => [
        post.id,
        { ...post, slug: post.id, post_type: 'experience', created_at: '2026-01-02T00:00:00Z' },
      ]),
    ),
    bookmarks: Object.fromEntries(hidden.map(id => [id, { hide: true }])),
  }) as unknown as PostsResponseBody

describe('experience landing page', () => {
  beforeEach(() => {
    vi.mocked(getPosts).mockReset()
    vi.mocked(getPosts).mockResolvedValue(page([]))
  })

  it('shows the newest matching experiences below the guide, without the ones the viewer hid', async () => {
    vi.mocked(getPosts).mockResolvedValue(
      page(
        [
          { id: 'approved-in-a-day', title: 'Approved in a day' },
          { id: 'hidden-report', title: 'Hidden report' },
        ],
        ['hidden-report'],
      ),
    )
    render(
      await ExperienceLandingPage({
        params: Promise.resolve({ vertical: 'credit-card-data-points' }),
      }),
    )

    expect(vi.mocked(getPosts).mock.calls).toEqual([
      [
        {
          searchParams: {
            post_types: 'experience',
            experience_template_key: 'credit_card',
            sort: 'new',
            limit: 3,
          },
        },
      ],
    ])
    expect(screen.getByRole('link', { name: 'Approved in a day' })).toHaveAttribute(
      'href',
      '/experience/approved-in-a-day',
    )
    expect(screen.queryByText('Hidden report')).toBeNull()
    expect(screen.getByRole('link', { name: 'See all matching experiences' })).toHaveAttribute(
      'href',
      '/experiences?template=credit_card',
    )
    expect(screen.queryByRole('link', { name: 'Share the first one' })).toBeNull()
  })

  it('invites the visitor to share the first experience when none match', async () => {
    render(await ExperienceLandingPage({ params: Promise.resolve({ vertical: 'employers' }) }))

    expect(screen.getByRole('link', { name: 'Share the first one' })).toHaveAttribute(
      'href',
      '/login?next=%2Fexperiences%2Fcreate%3Ftemplate%3Demployer',
    )
    expect(screen.queryByRole('link', { name: 'See all matching experiences' })).toBeNull()
  })

  it('keeps the guide when the experiences cannot be loaded', async () => {
    vi.mocked(getPosts).mockRejectedValue(new Error('unavailable'))
    render(await ExperienceLandingPage({ params: Promise.resolve({ vertical: 'employers' }) }))

    expect(screen.getByRole('heading', { level: 1 })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Latest experiences' })).toBeNull()
  })

  it('names the filter on the experience list and offers the full list', async () => {
    render(
      await ExperiencesPage({ searchParams: Promise.resolve({ template: 'citizenship_visa' }) }),
    )

    expect(screen.getByRole('region', { name: 'citizenship_visa' })).toBeVisible()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Citizenship and visa experiences' }),
    ).toBeVisible()
    expect(screen.getByRole('link', { name: 'Show all experiences' })).toHaveAttribute(
      'href',
      '/experiences',
    )
  })

  it('ignores a template that does not exist', async () => {
    render(await ExperiencesPage({ searchParams: Promise.resolve({ template: 'constructor' }) }))

    expect(screen.getByRole('region', { name: 'every template' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Show all experiences' })).toBeNull()
  })

  it('publishes the guide metadata and sends signed-out visitors to login before sharing', async () => {
    const props = { params: Promise.resolve({ vertical: 'credit-cards' }) }
    const metadata = await generateMetadata(props)

    expect(metadata.title).toContain('Credit card experiences')
    expect(metadata.alternates?.canonical).toBe('/explore/credit-cards')
    render(await ExperienceLandingPage(props))
    expect(screen.getByRole('heading', { level: 1, name: 'Credit card experiences' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'What is an experience?' })).toHaveAttribute(
      'href',
      '/article/experiences-explained',
    )
    expect(screen.getByRole('link', { name: 'Share your experience' })).toHaveAttribute(
      'href',
      '/login?next=%2Fexperiences%2Fcreate%3Ftemplate%3Dcredit_card',
    )
  })

  it('connects the credit card search page to the guide and the card template', async () => {
    const props = { params: Promise.resolve({ vertical: 'credit-card-data-points' }) }
    const metadata = await generateMetadata(props)
    expect(metadata.title).toContain('Credit card data points')
    expect(metadata.description).toContain('On Vouchington, we call them experiences.')
    expect(metadata.alternates?.canonical).toBe('/explore/credit-card-data-points')
    render(await ExperienceLandingPage(props))
    expect(screen.getByRole('heading', { level: 1, name: 'Credit card data points' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Credit card experiences' })).toHaveAttribute(
      'href',
      '/explore/credit-cards',
    )
    expect(screen.getByRole('link', { name: 'Share your experience' })).toHaveAttribute(
      'href',
      '/login?next=%2Fexperiences%2Fcreate%3Ftemplate%3Dcredit_card',
    )
  })

  it.each([
    ['credit-card-reconsideration', '/explore/credit-cards', 'credit_card'],
    ['bank-bonus-data-points', '/explore/bank-accounts', 'bank_account'],
    ['visa-processing-times', '/explore/citizenship-visas', 'citizenship_visa'],
  ])('connects %s to its guide and posting template', async (vertical, guideHref, template) => {
    const props = { params: Promise.resolve({ vertical }) }
    const metadata = await generateMetadata(props)

    expect(metadata.alternates?.canonical).toBe(`/explore/${vertical}`)
    render(await ExperienceLandingPage(props))
    expect(screen.getAllByRole('link').some(link => link.getAttribute('href') === guideHref)).toBe(
      true,
    )
    expect(screen.getByRole('link', { name: 'Share your experience' })).toHaveAttribute(
      'href',
      `/login?next=${encodeURIComponent(`/experiences/create?template=${template}`)}`,
    )
  })

  it('offers browsing when the guide has no registered posting template', async () => {
    vi.mocked(findExperienceTemplateForGuide).mockReturnValueOnce(undefined)
    render(await ExperienceLandingPage({ params: Promise.resolve({ vertical: 'universities' }) }))

    expect(screen.queryByRole('link', { name: 'Share your experience' })).not.toBeInTheDocument()
    const browseAction = screen.getAllByRole('link', { name: 'Browse experiences' }).at(-1)
    expect(browseAction).toHaveAttribute('data-pw', 'button')
    expect(browseAction).toHaveAttribute('href', '/experiences')
  })

  it('links to every guide from the Experiences feed', async () => {
    render(await ExperiencesPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getAllByRole('link')).toHaveLength(7)
    expect(screen.queryByText(/data points/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Credit card experiences' })).toHaveAttribute(
      'href',
      '/explore/credit-cards',
    )
  })

  it('rejects a vertical outside the public guide list', async () => {
    const props = { params: Promise.resolve({ vertical: 'private' }) }

    await expect(generateMetadata(props)).rejects.toMatchObject({
      digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
    })
    await expect(ExperienceLandingPage(props)).rejects.toMatchObject({
      digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
    })
  })
})
