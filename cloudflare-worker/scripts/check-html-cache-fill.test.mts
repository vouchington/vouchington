import { describe, expect, it } from 'vitest'
import { checkHtmlCacheFill } from './check-html-cache-fill.mts'

describe('standalone document cache smoke check', () => {
  it('verifies the nonce from the fill request on the admitted document', async () => {
    await checkHtmlCacheFill(3000, async (url, init) => {
      if (url instanceof URL && url.pathname === '/plans') {
        return new Response('plans-page-heading', {
          headers: {
            'content-type': 'text/html',
            'x-voucha-public-document': '1',
            'cache-control': 'private, no-cache, no-store, max-age=0, must-revalidate',
          },
        })
      }
      if (url instanceof URL && url.pathname === '/') {
        return new Response(
          '<!DOCTYPE html><html data-voucha-public-document="1" lang="en"><body><div data-voucha-home="ready"><span data-voucha-home-aside="ready">trending-topics-aside-heading</span></div><!--$--><!--/$--><!--$--><!--/$--></body></html>',
          {
            headers: {
              'content-type': 'text/html',
              'x-voucha-public-document': 'home',
              'cache-control': 'private, no-cache, no-store, max-age=0, must-revalidate',
            },
          },
        )
      }
      expect(url instanceof URL && url.href).toBe('http://127.0.0.1:3000/explore')
      const headers = new Headers(init?.headers)
      expect(headers.get('x-voucha-request-kind')).toBe('cache-fill')
      const nonce = headers.get('x-nonce')
      expect(nonce).toBeTruthy()
      expect(headers.get('content-security-policy')).toContain(`'nonce-${nonce}'`)
      return new Response(`<script nonce="${nonce}"></script>`, {
        headers: { 'content-type': 'text/html', 'cache-control': 'public' },
      })
    })
  })

  it('reports the origin policy when an unacknowledged private response is rejected', async () => {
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
            headers: { 'content-type': 'text/html' },
          }),
      ),
    ).rejects.toThrow('Expected placeholder in HTML')
  })
})
