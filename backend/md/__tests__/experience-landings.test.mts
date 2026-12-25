import { ARTICLE_LANDING_SLUGS, LANDING_PATHS } from '@ts-shared/route-classification'
import { createRequest } from '@voucha/test-helpers/api/server'
import { describe, expect, it } from 'vitest'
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
