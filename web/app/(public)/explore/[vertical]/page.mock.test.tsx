import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { findExperienceTemplateForGuide } from '@ts-shared/experiences'
import { defaultTranslator } from '@/test-helpers/i18n/default-translator'
import { describe, expect, it, vi } from 'vitest'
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

vi.mock(import('@/lib/i18n/use-translations'), async importOriginal => ({
  ...(await importOriginal()),
  useTranslations: () => defaultTranslator,
}))

vi.mock(import('@/components/posts/post-list-page'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    PostListPage: (({ beforePosts }: Parameters<typeof actual.PostListPage>[0]) => (
      <section>{beforePosts}</section>
    )) as unknown as typeof actual.PostListPage,
  }
})

describe('experience landing page', () => {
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
