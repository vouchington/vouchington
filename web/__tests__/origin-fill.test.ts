import { describe, expect, it } from 'vitest'
import unmatched from '../app/[...unmatched]/page'

describe('origin cache fills', () => {
  it('sends unmatched URLs to the Next.js 404 boundary', () => {
    expect(() => unmatched()).toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
  })
})
