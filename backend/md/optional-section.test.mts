import { describe, expect, it } from 'vitest'
import { optionalSection } from './optional-section.mts'

describe('optionalSection', () => {
  it('keeps the section when the read succeeds', async () => {
    expect(await optionalSection(Promise.resolve(['## Heading', 'text']))).toEqual([
      '## Heading',
      'text',
    ])
  })

  it('leaves the section out when the read fails', async () => {
    expect(await optionalSection(Promise.reject(new Error('read failed')))).toEqual([])
  })
})
