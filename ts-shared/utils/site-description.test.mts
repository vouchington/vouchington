import { describe, expect, it } from 'vitest'
import { SITE_DESCRIPTION } from './site-description.mts'

describe('site description', () => {
  it('fits a search result and the one-line llms.txt summary', () => {
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(160)
    expect(SITE_DESCRIPTION).not.toMatch(/\n/)
    expect(SITE_DESCRIPTION).toContain('Vouchington')
  })
})
