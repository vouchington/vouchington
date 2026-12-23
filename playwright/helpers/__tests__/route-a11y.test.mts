import { describe, expect, it } from 'vitest'
import { routeA11yRoutes } from '../route-a11y.mts'
import { routesWithoutA11yCheck, staleA11yEntries } from '../route-sweep/a11y-coverage.mts'
import { discoverAppRoutePatterns, routeA11yCoverage } from '../route-sweep/index.mts'

describe('routeA11yRoutes', () => {
  const PATTERNS = [
    '/admin/queues',
    '/healthz',
    '/list/[id]',
    '/my/privacy',
    '/my/profile',
    '/plans',
    '/review/[id]',
  ]

  it('gives signed-out visitors only the pages open to them', () => {
    const patterns = routeA11yRoutes('signed-out', PATTERNS).map(route => route.pattern)
    expect(patterns).toStrictEqual(['/plans', '/review/[id]'])
  })

  it('gives an administrator every page, with its dynamic parts filled in', () => {
    const routes = routeA11yRoutes('administrator', PATTERNS)
    expect(routes.map(route => route.pattern)).toStrictEqual([
      '/admin/queues',
      '/my/privacy',
      '/my/profile',
      '/plans',
      '/review/[id]',
    ])
    expect(routes.at(-1)?.path).toMatch(/^\/review\/[0-9a-f-]{36}$/)
  })
})

describe('routeA11yCoverage', () => {
  it('opens the settings of one topic type, and the behavior form of each', () => {
    expect(routeA11yCoverage('/card/[id]/settings/domains')).toMatchObject({
      kind: 'checked',
      path: expect.stringMatching(/^\/card\/[0-9a-f-]{36}\/settings\/domains$/),
    })
    expect(routeA11yCoverage('/topic/[id]/settings/behavior')).toMatchObject({ kind: 'checked' })
    expect(routeA11yCoverage('/topic/[id]/settings/domains')).toStrictEqual({
      kind: 'same-as',
      pattern: '/card/[id]/settings/domains',
    })
  })

  it('refuses a new page under a topic type that nobody registered', () => {
    expect(() => routeA11yCoverage('/card/[id]/offers')).toThrow('Unmapped dynamic route')
    expect(() => routeA11yCoverage('/source/[id]/offers')).toThrow('Unmapped dynamic route')
  })
})

describe('routesWithoutA11yCheck', () => {
  it('names a page whose only stand-in does not exist', () => {
    const patterns = [...discoverAppRoutePatterns(), '/source/[id]/settings/new']
    expect(routesWithoutA11yCheck(patterns)).toStrictEqual(['/source/[id]/settings/new'])
  })

  it('names an entry whose page was removed', () => {
    const patterns = discoverAppRoutePatterns().filter(pattern => pattern !== '/list/[id]')
    expect(staleA11yEntries(patterns)).toStrictEqual(['/list/[id]'])
  })
})
