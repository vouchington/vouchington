import { describe, expect, it } from 'vitest'
import { metadata } from './page'

describe('repeat-infringer-policy page metadata', () => {
  it('has its own title', () => {
    expect(metadata).toMatchObject({ title: 'Repeat-infringer policy' })
  })
})
