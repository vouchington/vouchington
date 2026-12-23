import { describe, expect, it } from 'vitest'
import { routeA11yRoutes } from '../route-a11y.mts'

describe('routeA11yRoutes', () => {
  const PATTERNS = ['/admin/queues', '/healthz', '/my/privacy', '/plans', '/review/[id]']

  it('gives signed-out visitors only the pages open to them', () => {
    const patterns = routeA11yRoutes('signed-out', PATTERNS).map(route => route.pattern)
    expect(patterns).toStrictEqual(['/plans', '/review/[id]'])
  })

  it('gives an administrator every page, with its dynamic parts filled in', () => {
    const routes = routeA11yRoutes('administrator', PATTERNS)
    expect(routes.map(route => route.pattern)).toStrictEqual([
      '/admin/queues',
      '/my/privacy',
      '/plans',
      '/review/[id]',
    ])
    expect(routes.at(-1)?.path).toMatch(/^\/review\/[0-9a-f-]{36}$/)
  })
})
