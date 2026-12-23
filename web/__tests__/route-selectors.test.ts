import { describe, expect, it } from 'vitest'
import { chromeSelectorId, routeSelectorId } from '@vouchington/localization'
import { renderRouteSelectors, routeSelectorsFrom } from '../route-selectors.mts'

describe('route selectors', () => {
  it('derives one selector per route from its message keys, in any row order', () => {
    expect(
      routeSelectorsFrom([
        { consumer: 'web', pattern: '/copy', alias: 'copy.title' },
        { consumer: 'web', pattern: '/copy', alias: 'copy.body' },
        { consumer: 'web', pattern: '/empty' },
        { consumer: 'web', pattern: 'web.chrome', alias: 'nav.home' },
        { consumer: 'native', pattern: '/native', alias: 'native.title' },
      ]),
    ).toEqual({
      chromeSelector: chromeSelectorId(['nav.home']),
      routes: [
        {
          pattern: '/copy',
          selectorId: routeSelectorId('/copy', ['copy.body', 'copy.title']),
          hasMembership: true,
        },
        { pattern: '/empty', selectorId: routeSelectorId('/empty', []), hasMembership: false },
      ],
    })
  })

  it('refuses a catalog without the shared page keys', () => {
    expect(() => routeSelectorsFrom([{ consumer: 'web', pattern: '/empty' }])).toThrow(
      'The route catalog has no web.chrome rows',
    )
  })

  it('renders a module with both exports', () => {
    const source = renderRouteSelectors({
      chromeSelector: 'web.chrome.example',
      routes: [{ pattern: '/copy', selectorId: 'web.route.copy', hasMembership: true }],
    })

    expect(source).toContain('export const WEB_CHROME_SELECTOR = "web.chrome.example"')
    expect(source).toContain(
      '{"pattern":"/copy","selectorId":"web.route.copy","hasMembership":true}',
    )
  })
})
