import { createRequest } from '@voucha/test-helpers/api/server'
import { describe, expect, it } from 'vitest'
import '../index.mts'

describe('experience guide Markdown', () => {
  it('serves the French guide with its canonical HTML URL', async () => {
    const request = createRequest()
    const response = await request
      .get('/md/experiences/credit-cards')
      .set('Accept-Language', 'fr-CA,fr;q=0.8')
      .expect(200)

    expect(response.headers['content-type']).toContain('text/markdown')
    expect(response.headers['content-language']).toBe('fr')
    expect(response.headers.vary).toContain('Accept-Language')
    expect(response.text).toContain('# Expériences avec les cartes de crédit')
    expect(response.text).toContain('https://voucha.ai/experiences/credit-cards')
    expect(response.text).toContain(
      '[Qu’est-ce qu’une expérience ?](https://voucha.ai/article/experiences-explained)',
    )
  })

  it('returns 404 for the private contribution slug', async () => {
    const request = createRequest()
    await request.get('/md/experiences/create').expect(404)
  })
})
