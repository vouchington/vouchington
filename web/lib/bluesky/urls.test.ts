import { describe, expect, it } from 'vitest'
import { blueskyComposeUrl, blueskyProfileUrl } from './urls'

function composedText(title: string, pathname = '/discussion/best-card'): string {
  return new URL(blueskyComposeUrl(title, pathname)).searchParams.get('text') ?? ''
}

describe('Bluesky URLs', () => {
  it('links a profile by DID', () => {
    expect(blueskyProfileUrl('did:plc:abc123')).toBe('https://bsky.app/profile/did:plc:abc123')
  })

  it('fills the composer with the title and the link', () => {
    expect(composedText('Fees & perks: 50% off?')).toBe(
      'Fees & perks: 50% off?\n\nhttps://voucha.ai/discussion/best-card',
    )
  })

  it('sends only the link for a post without a title', () => {
    expect(composedText('')).toBe('https://voucha.ai/discussion/best-card')
  })

  it('shortens a long title to fit 300 graphemes and keeps the whole link', () => {
    const family = '👨‍👩‍👧'
    const text = composedText(family.repeat(400))
    const graphemes = [...new Intl.Segmenter().segment(text)]

    expect(graphemes).toHaveLength(300)
    expect(text).toMatch(/👨‍👩‍👧…\n\nhttps:\/\/voucha\.ai\/discussion\/best-card$/u)
  })
})
