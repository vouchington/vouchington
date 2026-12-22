import { describe, expect, it, vi } from 'vitest'
import { readUrlVersionForTest } from '@voucha/test-helpers/entities/urls'
import { insertSameUrlConcurrentlyForTest } from '@voucha/test-helpers/url-canonical-races'
import { invalidate } from '@services/entity-cache'
import { addUrl, addUrls } from './upsert.mts'

async function createHtmlUrl() {
  const url = await addUrl(null, `https://known-${crypto.randomUUID()}.example.com/page`, {
    content_type: 'text/html',
  })
  if (!url) throw new Error('Expected a URL')
  return url
}

describe('URL upsert conflicts', () => {
  it.each([undefined, 'text/html'])(
    'preserves the row and cache when re-adding with %s',
    async content_type => {
      const url = await createHtmlUrl()
      const before = await readUrlVersionForTest(url.id)
      using invalidation = vi.spyOn(invalidate, 'urls')
      expect(await addUrl(null, url.url, { content_type })).toEqual(url)
      expect(await readUrlVersionForTest(url.id)).toEqual(before)
      expect(invalidation).not.toHaveBeenCalled()
    },
  )

  it('saves a changed media type and invalidates only changed URLs in a mixed batch', async () => {
    const url = await createHtmlUrl()
    const known = await addUrl(null, `${url.url}/known`, { content_type: 'application/pdf' })
    if (!known) throw new Error('Expected a known URL')
    using invalidation = vi.spyOn(invalidate, 'urls')
    const batch = await addUrls(null, [known.url, url.url], { content_type: 'application/pdf' })
    expect(batch.map(row => row.id)).toEqual([known.id, url.id])
    expect((await readUrlVersionForTest(url.id)).mime_type).toBe('application/pdf')
    expect(invalidation).toHaveBeenCalledExactlyOnceWith(url.url, url.id)
  })

  it('returns the winning row to both sessions after an insert conflict', async () => {
    const { hostname } = await createHtmlUrl()
    const href = `https://${hostname.hostname}/race`
    const { first, second } = await insertSameUrlConcurrentlyForTest(href, hostname.id)
    expect(first).toMatchObject([
      {
        url: href,
        inserted: true,
        hostname: { id: hostname.id },
        canonical_hostname_id: hostname.id,
      },
    ])
    expect(second).toEqual([{ ...first[0], inserted: false }])
  })
})
