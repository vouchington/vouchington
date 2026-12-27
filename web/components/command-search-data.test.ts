import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import {
  EMPTY_RESULTS,
  getMatchingShortcuts,
  getSearchTabs,
  searchByTab,
  type Translator,
} from './command-search-data'
import { DERIVED_PAGE_SHORTCUTS } from '@/lib/navigation/derive-page-shortcuts'
import { LANDING_PATHS } from '@ts-shared/route-classification'

describe('getMatchingShortcuts', () => {
  let t: Translator

  beforeAll(async () => {
    t = createTranslator('en', enMessages)
  })

  it('matches translated page names without accents', () => {
    const translate: Translator = () => 'Configuración'
    expect(getMatchingShortcuts(translate, 'configuracion', false).length).toBeGreaterThan(0)
  })

  it('returns empty array for blank query', () => {
    expect(getMatchingShortcuts(t, '', false)).toEqual([])
  })

  it('returns matching public shortcuts for unauthenticated user', () => {
    const results = getMatchingShortcuts(t, 'news', false)
    expect(results.some(s => s.href === '/news')).toBe(true)
  })

  it('finds public experience guides by title', () => {
    expect(getMatchingShortcuts(t, 'Credit card experiences', false)).toContainEqual(
      expect.objectContaining({ href: '/explore/credit-cards' }),
    )
  })

  it.each([
    ['software eng', '/explore/software-engineering'],
    ['AI tools', '/explore/ai'],
    ['visa processing', '/explore/visa-processing-times'],
    ['explore', '/explore'],
  ])('finds the landing page for "%s"', (query, href) => {
    expect(getMatchingShortcuts(t, query, false).map(shortcut => shortcut.href)).toContain(href)
  })

  it.each([
    ['signed out', false, false],
    ['signed in', false, true],
    ['an administrator', true, true],
  ])('finds every landing page by its exact title when %s', (_viewer, isAdmin, isAuthenticated) => {
    const landings = DERIVED_PAGE_SHORTCUTS.filter(s => LANDING_PATHS.includes(s.href))
    expect(landings).toHaveLength(LANDING_PATHS.length)
    const missing = landings.filter(
      ({ label, href }) =>
        !getMatchingShortcuts(t, t(label), isAdmin, isAuthenticated).some(s => s.href === href),
    )
    expect(missing).toEqual([])
  })

  it('limits results to 5', () => {
    const results = getMatchingShortcuts(t, 'a', true, true)
    expect(results.length).toBeLessThanOrEqual(5)
  })

  it('returns entity-scoped admin shortcuts for administrators', () => {
    expect(getMatchingShortcuts(t, 'create topic', true)).toContainEqual(
      expect.objectContaining({
        href: '/topics/create',
      }),
    )
    expect(getMatchingShortcuts(t, 'topic aliases', true)).toContainEqual(
      expect.objectContaining({
        href: '/topics/aliases',
      }),
    )
    const recommendResults = getMatchingShortcuts(t, 'recommendations', true, true)
    expect(recommendResults).toContainEqual(
      expect.objectContaining({
        href: '/topic-recommendations',
      }),
    )
    expect(recommendResults.some(s => t(s.label) === 'Recommend New Topics')).toBe(true)
  })

  it('only suggests global evaluations to administrators', () => {
    const evaluations = expect.objectContaining({ href: '/admin/evals' })
    expect(getMatchingShortcuts(t, 'evaluations', true, true)).toContainEqual(evaluations)
    expect(getMatchingShortcuts(t, 'evaluations', false, true)).not.toContainEqual(evaluations)
    expect(getMatchingShortcuts(t, 'evaluations', false)).not.toContainEqual(evaluations)
  })

  it('keeps admin shortcut hrefs on canonical routes', () => {
    const migratedTopicAdminPrefix = '/admin/topics'
    const derivedHrefs = DERIVED_PAGE_SHORTCUTS.map(s => s.href)
    expect(derivedHrefs).toContain('/urls')
    expect(derivedHrefs).toContain('/users')
    expect(derivedHrefs).toContain('/admin/moderation-analytics')
    expect(derivedHrefs).toContain('/admin/oauth-clients')
    expect(derivedHrefs).toContain('/curated-asides/topics')
    expect(derivedHrefs).toContain('/rss-feed-categories')
    expect(derivedHrefs).toContain('/admin/queues')
    expect(derivedHrefs).not.toContain(`${migratedTopicAdminPrefix}/create`)
    expect(derivedHrefs).not.toContain(`${migratedTopicAdminPrefix}/aliases`)
  })

  it('keeps public post and community shortcut hrefs on canonical routes', () => {
    const publicHrefs = DERIVED_PAGE_SHORTCUTS.filter(s => s.bucket === 'public').map(s => s.href)
    expect(publicHrefs).toContain('/posts')
    expect(publicHrefs).toContain('/communities')
  })

  it('assigns stable data-pw values to every page shortcut', () => {
    expect(DERIVED_PAGE_SHORTCUTS.every(s => s.dataPw.startsWith('search-page-shortcut-'))).toBe(
      true,
    )
    expect(DERIVED_PAGE_SHORTCUTS.find(s => s.href === '/urls')?.dataPw).toBe(
      'search-page-shortcut-urls',
    )
  })
})

describe('getSearchTabs', () => {
  let t: Translator

  beforeAll(async () => {
    t = createTranslator('en', enMessages)
  })

  it('contains Communities after Topics when the full tab list is enabled', () => {
    const tabValues = getSearchTabs({ fediverse: true }, true).map(tab => tab.value)
    const topicsIdx = tabValues.indexOf('topics')
    const communitiesIdx = tabValues.indexOf('communities')
    expect(communitiesIdx).toBe(topicsIdx + 1)
  })

  it('has Communities tab with the expected label', () => {
    const communitiesTab = getSearchTabs({ fediverse: true }, true).find(
      tab => tab.value === 'communities',
    )
    expect(communitiesTab).toBeDefined()
    expect(t(communitiesTab!.label)).toBe('Communities')
  })

  it('offers People only to a signed-in viewer', () => {
    const hasPeople = (isAuthenticated: boolean) =>
      getSearchTabs({}, isAuthenticated).some(tab => tab.value === 'people')
    expect(hasPeople(true)).toBe(true)
    expect(hasPeople(false)).toBe(false)
  })

  it('omits Fediverse when its feature flag is disabled', () => {
    expect(getSearchTabs({ fediverse: false }, true).some(tab => tab.value === 'fediverse')).toBe(
      false,
    )
  })
})

describe('EMPTY_RESULTS', () => {
  it('has communities array', () => {
    expect(EMPTY_RESULTS.communities).toEqual([])
  })
})

const signal = new AbortController().signal

/** One match per endpoint, so a tab that asks the wrong one fills the wrong group. */
const RESPONSES: Record<string, unknown> = {
  '/api/v1/topics': { results: [{ id: 'topics' }], topics: { topics: { id: 'topics' } } },
  '/api/v1/posts': { results: [{ id: 'posts' }], posts: { posts: { id: 'posts' } } },
  '/api/v1/rss-feed-items': { results: [{ id: 'news' }], rss_feed_items: { news: { id: 'news' } } },
  '/api/v1/hostnames': {
    results: [{ id: 'domains' }],
    hostnames: { domains: { id: 'domains' } },
  },
}

const fetchMock = vi.fn<typeof fetch>(async input => {
  const { pathname, searchParams } = new URL(
    input instanceof Request ? input.url : input,
    'https://voucha.test',
  )
  if (pathname !== '/api/v1/search') return Response.json(RESPONSES[pathname])
  // `GET /api/v1/search?group=` leaves every other group empty.
  const group = searchParams.get('group') ?? ''
  return Response.json({ ...EMPTY_RESULTS, [group]: [{ id: group }] })
})

describe('searchByTab', () => {
  beforeEach(() => {
    fetchMock.mockClear()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(['topics', 'posts', 'news', 'domains', 'people', 'sources', 'lists'] as const)(
    'fills only its own group on the %s tab',
    async tab => {
      const results = await searchByTab('test', tab, signal)

      expect(results).toEqual({ ...EMPTY_RESULTS, [tab]: [expect.objectContaining({ id: tab })] })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it.each(['pages', 'all'] as const)('asks the server for nothing on the %s tab', async tab => {
    expect(await searchByTab('test', tab, signal)).toEqual(EMPTY_RESULTS)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
