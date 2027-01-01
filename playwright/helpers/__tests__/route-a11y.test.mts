import { describe, expect, it } from 'vitest'
import { routeA11yRoutes } from '../route-a11y.mts'
import { routesWithoutA11yCheck, staleA11yEntries } from '../route-sweep/a11y-coverage.mts'
import { isRoutePath, routeA11yCoverage } from '../route-sweep/index.mts'

describe('routeA11yRoutes', () => {
  const PATTERNS = [
    '/admin/queues',
    '/healthz',
    '/list/[id]',
    '/login',
    '/my/privacy',
    '/my/profile',
    '/plans',
    '/review/[id]',
  ]

  it('gives signed-out visitors only the pages open to them', () => {
    const patterns = routeA11yRoutes('signed-out', PATTERNS).map(route => route.pattern)
    expect(patterns).toStrictEqual(['/login', '/plans', '/review/[id]'])
  })

  it('gives an administrator every page that opens signed in, with its dynamic parts filled in', () => {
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

describe('isRoutePath', () => {
  it('accepts a slug in place of an id, and refuses another page', () => {
    expect(isRoutePath('/card/chase/latest', '/card/[id]/latest')).toBe(true)
    expect(isRoutePath('/card/chase/experiences', '/card/[id]')).toBe(false)
    expect(isRoutePath('/feed/news', '/login')).toBe(false)
  })
})

describe('routeA11yCoverage', () => {
  it.each(['/my/urls/saved', '/my/urls/vouched'])('sweeps %s with axe when signed in', path => {
    expect(routeA11yCoverage(path)).toMatchObject({ kind: 'checked', path })
    expect(routeA11yRoutes('administrator', [path])).toMatchObject([{ pattern: path, path }])
    expect(routeA11yRoutes('signed-out', [path])).toStrictEqual([])
  })
  it('counts a page that always redirects as the page it leads to', () => {
    expect(routeA11yCoverage('/curated-asides')).toStrictEqual({
      kind: 'same-as',
      pattern: '/curated-asides/topics',
    })
    expect(routeA11yCoverage('/topic/[id]/discussions')).toStrictEqual({
      kind: 'same-as',
      pattern: '/card/[id]/posts',
    })
  })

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
  it('names a new page of a topic type, even when the card has the same page', () => {
    const patterns = ['/card/[id]/settings/new', '/topic/[id]/settings/new']
    expect(routesWithoutA11yCheck(patterns)).toStrictEqual(['/topic/[id]/settings/new'])
  })

  it('leaves out a page with a written reason', () => {
    expect(routesWithoutA11yCheck(['/healthz'])).toStrictEqual([])
  })

  it('names an entry whose page was removed', () => {
    expect(staleA11yEntries([])).toContain('/list/[id]')
    expect(staleA11yEntries(['/list/[id]'])).not.toContain('/list/[id]')
  })
})
