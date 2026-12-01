import { describe, expect, it } from 'vitest'
import { metadata } from './page'

describe('counter-notice page metadata', () => {
  it('has its own title', () => {
    expect(metadata).toMatchObject({ title: 'Counter-notice and restoration' })
  })
})
