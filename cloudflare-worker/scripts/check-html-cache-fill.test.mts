import { describe, expect, it } from 'vitest'
import { checkHtmlCacheFill } from './check-html-cache-fill.mts'

describe('standalone document cache smoke check', () => {
  it('verifies the nonce from the fill request on the admitted document', async () => {
    await checkHtmlCacheFill(3000, async (url, init) => {
      if (url instanceof URL && url.pathname === '/email/unsubscribe') {
        return new Response('news_digest', { headers: { 'cache-control': 'private' } })
      }
      const headers = new Headers(init?.headers)
      expect(headers.get('x-voucha-request-kind')).toBe('cache-fill')
      const nonce = headers.get('x-nonce')
      expect(nonce).toBeTruthy()
      expect(headers.get('content-security-policy')).toContain(`'nonce-${nonce}'`)
      return new Response(`plans-page-heading<script nonce="${nonce}"></script>`, {
        headers: { 'content-type': 'text/html', 'cache-control': 'public' },
      })
    })
  })

  it('reports the origin policy when a private response is rejected', async () => {
    await expect(
      checkHtmlCacheFill(
        3000,
        async () =>
          new Response('private', {
            headers: { 'content-type': 'text/html', 'cache-control': 'private, no-store' },
          }),
      ),
    ).rejects.toThrow('Origin Cache-Control was private, no-store')
  })

  it('rejects admitted HTML that omitted the placeholder', async () => {
    await expect(
      checkHtmlCacheFill(
        3000,
        async () =>
          new Response('<html></html>', {
            headers: { 'content-type': 'text/html', 'cache-control': 'public' },
          }),
      ),
    ).rejects.toThrow('Expected placeholder in HTML')
  })
})
