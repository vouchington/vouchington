import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createListUnsubscribeHeaders,
  emailUnsubscribePath,
  previewEmailUnsubscribe,
} from './email-preferences.mts'

describe('mail client unsubscribe links', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('previews only the category from the header and preserves the token in the page link', () => {
    vi.stubEnv(
      'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS',
      'test:raw32:this fake test key is not secret',
    )
    const headers = createListUnsubscribeHeaders('recipient', 'community_digest')
    const url = new URL(headers['List-Unsubscribe'].slice(1, -1))
    const token = url.searchParams.get('token')
    if (!token) throw new Error('Missing unsubscribe token')
    expect(url.pathname).toBe('/api/v1/email-unsubscribe')
    expect(previewEmailUnsubscribe(token)).toStrictEqual({ category: 'community_digest' })
    expect(emailUnsubscribePath(token)).toBe(`/email/unsubscribe${url.search}`)
  })

  it('sends a missing token to the invalid link page', () => {
    expect(emailUnsubscribePath('')).toBe('/email/unsubscribe')
  })
})
