import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'

describe('GET /api/v1/copyright-jurisdiction-availability', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is anonymous, uncached, and reports only current intake availability', async () => {
    const response = await createRequest()
      .get('/api/v1/copyright-jurisdiction-availability')
      .expect(200)

    expect(response.headers['cache-control']).toContain('no-store')
    expect(Object.keys(response.body)).toEqual(['copyright_jurisdiction_availability'])
    expect(Object.keys(response.body.copyright_jurisdiction_availability).toSorted()).toEqual([
      'eu_dsa',
      'uk',
      'us_dmca',
    ])
    expect(typeof response.body.copyright_jurisdiction_availability.eu_dsa).toBe('boolean')
    expect(typeof response.body.copyright_jurisdiction_availability.uk).toBe('boolean')
    expect(typeof response.body.copyright_jurisdiction_availability.us_dmca).toBe('boolean')
  })

  it.each([
    ['false', false],
    ['true', true],
  ])('reports US intake as %s when the switch is %s', async (setting, open) => {
    vi.stubEnv('COPYRIGHT_INTAKE_ENABLED', setting)

    const response = await createRequest()
      .get('/api/v1/copyright-jurisdiction-availability')
      .expect(200)

    expect(response.body.copyright_jurisdiction_availability.us_dmca).toBe(open)
  })
})
