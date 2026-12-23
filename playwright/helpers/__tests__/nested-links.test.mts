import { describe, expect, it } from 'vitest'
import { nestedLinkPatterns, nestedMalformedLink } from '../route-sweep/index.mts'
import { nestedLinksWithoutParent } from '../route-sweep/nested-links.mts'

const IMPOSSIBLE = 'not%20a%20real%20value'

describe('nested malformed links', () => {
  it('selects only routes with more than one dynamic part', () => {
    expect(
      nestedLinkPatterns(['/card/[id]/tags/[objectType]', '/card/[id]/news', '/cards']),
    ).toStrictEqual(['/card/[id]/tags/[objectType]'])
  })

  it('keeps the given or seeded parent and replaces the part after it', () => {
    const parents = { '/landing/[idOrUsername]': '/landing/someone' }

    expect(nestedMalformedLink('/landing/[idOrUsername]/[slug]/analytics', parents)).toBe(
      `/landing/someone/${IMPOSSIBLE}/analytics`,
    )
    expect(nestedMalformedLink('/user/[idOrUsername]/tags/[objectType]', parents)).toBe(
      `/user/tests/tags/${IMPOSSIBLE}`,
    )
  })

  it('names a route whose parent has no real address, and refuses to open it', () => {
    const unknown = '/unknown/[id]/part/[partId]'

    expect(
      nestedLinksWithoutParent([
        unknown,
        '/user/[idOrUsername]/tags/[objectType]',
        '/url/[urlValue]/tags/[objectType]',
      ]),
    ).toStrictEqual([unknown])
    expect(() => nestedMalformedLink(unknown, {})).toThrow('No real address for /unknown/[id]')
  })
})
