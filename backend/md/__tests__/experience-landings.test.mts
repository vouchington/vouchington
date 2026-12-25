import { ARTICLE_LANDING_SLUGS, LANDING_PATHS } from '@ts-shared/route-classification'
import * as anonymousCacheGeneration from '@services/entity-cache/anonymous-cache-generation'
import {
  createTestUser,
  insertTestCommunity,
  insertTestExperience,
  setMarkdownPostVotesForTest,
} from '@voucha/test-helpers'
import { updatePostTitleMarkdown } from '@voucha/test-helpers/entities/posts'
import { createRequest } from '@voucha/test-helpers/api/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderLatestExperiences } from '../experience-landings.mts'
import '../index.mts'

describe('experience guide Markdown', () => {
  it('serves the French guide with its canonical HTML URL', async () => {
    const request = createRequest()
    const response = await request
      .get('/md/explore/credit-cards')
      .set('Accept-Language', 'fr-CA,fr;q=0.8')
      .expect(200)

    expect(response.headers['content-type']).toContain('text/markdown')
    expect(response.headers['content-language']).toBe('fr')
    expect(response.headers.vary).toContain('Accept-Language')
    expect(response.headers.vary).toContain('Cookie')
    expect(response.headers.vary).toContain('Authorization')
    expect(response.text).toContain('# Expériences avec les cartes de crédit')
    expect(response.text).toContain('https://voucha.ai/explore/credit-cards')
    expect(response.text).toContain(
      '[Qu’est-ce qu’une expérience ?](https://voucha.ai/article/experiences-explained)',
    )
    expect(response.text).toContain('](https://voucha.ai/experiences/create?template=credit_card)')
  })

  it.each([
    ['en', 'Credit card data points', 'On Vouchington, we call them experiences.'],
    [
      'es',
      'Datos sobre solicitudes de tarjetas de crédito',
      'En Vouchington los llamamos experiencias.',
    ],
    [
      'fr',
      'Données sur les demandes de carte de crédit',
      'Sur Vouchington, nous les appelons des expériences.',
    ],
    [
      'pt',
      'Dados sobre pedidos de cartão de crédito',
      'Na Vouchington, nós os chamamos de experiências.',
    ],
  ] as const)('publishes the credit card search page in %s', async (locale, title, explanation) => {
    const response = await createRequest()
      .get('/md/explore/credit-card-data-points')
      .set('Accept-Language', locale)
      .expect(200)
    expect(response.headers['content-language']).toBe(locale)
    expect(response.text).toContain(`# ${title}`)
    expect(response.text).toContain(explanation)
    expect(response.text).toContain('https://voucha.ai/explore/credit-card-data-points')
    expect(response.text).toContain('](https://voucha.ai/explore/credit-cards)')
    expect(response.text).toContain('](https://voucha.ai/experiences/create?template=credit_card)')
  })

  it.each([
    ['credit-card-reconsideration', 'credit-cards', 'credit_card'],
    ['bank-bonus-data-points', 'bank-accounts', 'bank_account'],
    ['visa-processing-times', 'citizenship-visas', 'citizenship_visa'],
  ])('links %s to its guide and posting template', async (slug, guide, template) => {
    const response = await createRequest().get(`/md/explore/${slug}`).expect(200)

    expect(response.text).toContain(`url: "https://voucha.ai/explore/${slug}"`)
    expect(response.text).toContain(`](https://voucha.ai/explore/${guide})`)
    expect(response.text).toContain(`](https://voucha.ai/experiences/create?template=${template})`)
  })

  it('lists every landing page in the explore index', async () => {
    const response = await createRequest()
      .get('/md/explore')
      .set('Accept-Language', 'fr')
      .expect(200)

    expect(response.headers['content-language']).toBe('fr')
    expect(response.text).toContain('# Explorer')
    for (const path of LANDING_PATHS) {
      expect(response.text).toContain(`https://voucha.ai${path}`)
    }
  })

  it('serves a topic page in the requested language', async () => {
    const response = await createRequest()
      .get('/md/explore/credit-card-churning')
      .set('Accept-Language', 'es')
      .expect(200)

    expect(response.headers['content-language']).toBe('es')
    expect(response.text).toContain('url: "https://voucha.ai/explore/credit-card-churning"')
    expect(response.text).toContain('# ¿Qué es el churning de tarjetas de crédito?')
    expect(response.text).toContain('## Cómo funciona')
    expect(response.text).toContain('](https://voucha.ai/explore/chase-5-24-rule)')
  })

  it.each(ARTICLE_LANDING_SLUGS)('serves %s as Markdown', async slug => {
    const response = await createRequest().get(`/md/explore/${slug}`).expect(200)

    expect(response.text).toContain(`url: "https://voucha.ai/explore/${slug}"`)
    expect(response.text).not.toContain('/login')
  })

  it('returns 404 for the private contribution slug', async () => {
    const request = createRequest()
    await request.get('/md/explore/create').expect(404)
  })
})

// Each template below is written by no other test file, so its newest page is this file's own.
describe('latest experiences in Markdown', () => {
  beforeEach(() => {
    vi.spyOn(anonymousCacheGeneration, 'getAnonymousCacheGeneration').mockResolvedValue(
      crypto.randomUUID(),
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('links the newest matching experiences and the full list, but not an unvoted one', async () => {
    const user = await createTestUser()
    const id = crypto.randomUUID()
    const seed = (name: string) =>
      insertTestExperience({
        title: `${name} ${id}`,
        slug: `${name}-${id}`,
        createdById: user.id,
        vertical: 'airline_loyalty',
      })
    const listed = await seed('listed')
    await seed('unvoted')
    await setMarkdownPostVotesForTest({ postId: listed, countUp: 1 })

    const { text } = await createRequest().get('/md/explore/airline-loyalty').expect(200)

    expect(text).toContain('## Latest experiences')
    expect(text).toContain(`- [listed ${id}](https://voucha.ai/experience/listed-${id})`)
    expect(text).not.toContain(`unvoted ${id}`)
    expect(text).toContain('](https://voucha.ai/experiences?template=airline_loyalty)')
  })

  it('keeps an older voted experience when three newer ones have no votes', async () => {
    const user = await createTestUser()
    const id = crypto.randomUUID()
    const seed = (name: string) =>
      insertTestExperience({
        title: `${name} ${id}`,
        slug: `${name}-${id}`,
        createdById: user.id,
        vertical: 'airline_loyalty',
      })
    const olderVoted = await seed('older-voted')
    await setMarkdownPostVotesForTest({ postId: olderVoted, countUp: 1 })
    await seed('newer-unvoted-1')
    await seed('newer-unvoted-2')
    await seed('newer-unvoted-3')

    const section = await renderLatestExperiences('airline_loyalty', key => key)
    const joined = section.join('\n')

    expect(joined).toContain(
      `- [older-voted ${id}](https://voucha.ai/experience/older-voted-${id})`,
    )
    expect(joined).not.toContain(`newer-unvoted-1 ${id}`)
    expect(joined).not.toContain(`newer-unvoted-2 ${id}`)
    expect(joined).not.toContain(`newer-unvoted-3 ${id}`)
  })

  it('includes the popular communities card section on /md/explore/communities', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID()
    await insertTestCommunity({
      name: `MD Cards ${suffix}`,
      slug: `md-cards-${suffix}`,
      createdById: user.id,
    })

    const { text } = await createRequest().get('/md/explore/communities').expect(200)

    expect(text).toContain('## Popular communities')
    expect(text).toMatch(/^- \[.+\]\(https:\/\/voucha\.ai\/communities\/[^/)]+\)$/m)
    expect(text).toContain('](https://voucha.ai/communities?sort=members)')
  })

  it('uses the translated untitled post label on /md/explore/home-and-family', async () => {
    const user = await createTestUser()
    const id = crypto.randomUUID()
    const slug = `untitled-home-${id}`
    const postId = await insertTestExperience({
      title: `temp-${id}`,
      slug,
      createdById: user.id,
      vertical: 'airline_loyalty',
    })
    // posts_check requires non-empty title, markdown, or ai_summary_markdown.
    await updatePostTitleMarkdown(postId, '', 'Body without a title.')
    await setMarkdownPostVotesForTest({ postId, countUp: 1 })

    const { text } = await createRequest().get('/md/explore/home-and-family').expect(200)

    expect(text).toContain('## Latest experiences')
    expect(text).toContain(`- [Untitled Experience](https://voucha.ai/experience/${slug})`)
    expect(text).toContain('](https://voucha.ai/experiences)')
  })

  it('asks for the first experience when none match', async () => {
    // No other test writes a page for a template that does not exist.
    const template = `unused_${crypto.randomUUID()}`
    const section = await renderLatestExperiences(template, key => key)

    expect(section).toEqual([
      '## shared.experienceLanding.shared.latest',
      'shared.experienceLanding.shared.latestEmpty',
      expect.stringContaining(`](https://voucha.ai/experiences/create?template=${template})`),
    ])
  })

  it('adds matching experiences only to topic pages that name a template', async () => {
    const [cards, communities] = await Promise.all([
      createRequest().get('/md/explore/credit-card-churning').expect(200),
      createRequest().get('/md/explore/communities').expect(200),
    ])

    expect(cards.text).toContain('## Latest experiences')
    expect(communities.text).not.toContain('## Latest experiences')
  })
})
