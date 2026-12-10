import { describe, expect, it } from 'vitest'
import { isInvalidWebDocumentResponse } from './web-document-response.mts'

describe('isInvalidWebDocumentResponse', () => {
  it('allows text/markdown only on exact experience landing markdown paths', () => {
    expect(
      isInvalidWebDocumentResponse(
        new Response('markdown', { headers: { 'content-type': 'text/markdown; charset=utf-8' } }),
        'web',
        '/md/experiences/credit-cards',
      ),
    ).toBe(false)

    for (const contentType of ['text/plain', 'application/json', 'text/html']) {
      const expectedInvalid = contentType !== 'text/html'
      expect(
        isInvalidWebDocumentResponse(
          new Response('body', { headers: { 'content-type': contentType } }),
          'web',
          '/md/experiences/credit-cards',
        ),
      ).toBe(expectedInvalid)
    }

    expect(
      isInvalidWebDocumentResponse(
        new Response('markdown', { headers: { 'content-type': 'text/markdown' } }),
        'web',
        '/md/experiences/not-a-vertical',
      ),
    ).toBe(true)
  })
})
