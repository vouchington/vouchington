import { describe, expect, it } from 'vitest'
import { metadata } from './page'

describe('designated-agent page metadata', () => {
  it('has its own title', () => {
    expect(metadata).toMatchObject({ title: 'Designated agent status' })
  })
})
