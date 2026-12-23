import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NAV_INTENTS } from '../../intents'
import { findRouteEntry, getActiveIntent } from '../resolver'
import { EXACT_ROUTE_SECTIONS, ROUTE_SECTIONS, ROUTE_SECTION_ENTRIES } from '../route-sections'

// Route groups such as `(my)` are folders that are not part of the URL.
const routes = readdirSync(join(import.meta.dirname, '../../../../app'), {
  recursive: true,
  encoding: 'utf8',
})
  .filter(file => /(^|\/)page\.tsx?$/.test(file))
  .map(file => {
    const segments = file.split('/').slice(0, -1)
    return `/${segments.filter(segment => !segment.startsWith('(')).join('/')}`
  })

const links = NAV_INTENTS.flatMap(intent =>
  intent.groups.flatMap(group =>
    group.items.map(item => ({ section: intent.id, href: item.href })),
  ),
)

describe('route sections', () => {
  it('has an entry for every page', () => {
    expect(routes.length).toBeGreaterThan(0)
    expect(routes.filter(route => findRouteEntry(route) === undefined)).toEqual([])
  })

  it('has no entry that covers no page', () => {
    const used = new Set(routes.map(route => findRouteEntry(route)))
    const entries = [...ROUTE_SECTIONS.keys(), ...EXACT_ROUTE_SECTIONS.keys()]

    expect(entries.filter(entry => !used.has(entry))).toEqual([])
  })

  it('lists each path once', () => {
    const paths = ROUTE_SECTION_ENTRIES.map(([path]) => path)

    expect(paths.filter((path, index) => paths.indexOf(path) !== index)).toEqual([])
  })

  it('opens every sidebar link in the section that lists it', () => {
    expect(links.filter(link => getActiveIntent(link.href) !== link.section)).toEqual([])
  })

  it('matches whole path segments', () => {
    expect(getActiveIntent('/urls/anything')).toBe('web-search')
    expect(getActiveIntent('/urls-anything')).toBe('news')
  })

  it('puts every public copyright page in Moderation for signed-in people only', () => {
    const staffRoutes = new Set(['/copyright/email-review', '/copyright/review-queue'])
    const publicRoutes = routes.filter(
      route => route.split('/')[1] === 'copyright' && !staffRoutes.has(route),
    )

    expect(publicRoutes).toContain('/copyright/notices/[id]/guest')
    expect(publicRoutes.filter(route => getActiveIntent(route) !== 'moderation')).toEqual([])
    expect(publicRoutes.filter(route => getActiveIntent(route, true) !== 'news')).toEqual([])
    expect([...staffRoutes].map(route => getActiveIntent(route))).toEqual([
      'moderation',
      'moderation',
    ])
  })

  it('gives signed-out visitors no section that needs an account, on any page', () => {
    const needsAccount = new Set(
      NAV_INTENTS.filter(intent => intent.requiresAuth).map(intent => intent.id),
    )

    expect(
      routes.filter(route => {
        const section = getActiveIntent(route)!
        return getActiveIntent(route, true) !== (needsAccount.has(section) ? 'news' : section)
      }),
    ).toEqual([])
    expect(getActiveIntent('/plans', true)).toBe('news')
    expect(getActiveIntent('/list/[id]', true)).toBe('news')
    expect(getActiveIntent('/user/[idOrUsername]', true)).toBe('news')
  })
})
