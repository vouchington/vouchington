import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { getTopicIds } from '@services/topics'
import { searchRssFeeds } from '@services/rss-feeds'
import { searchCommunities } from '@services/communities'
import { searchPublicLists } from '@services/lists'
import { createTestUser, insertTestTopic, insertTestCommunity } from '@voucha/test-helpers'
import { insertTestList } from '@voucha/test-helpers/entities/lists'
import { insertTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds'

describe('name search', () => {
  const scope = randomUUID().replaceAll('-', '')
  const names = [
    'Crédit Agricole Travel',
    'About Credit Agricole',
    'North-Harbor 東京 Tower\tWharf\nQuay',
    'Shanghai 新東京 Tower',
    '100% C++ a_b path\\file',
    '1000 cats axb pathfile',
    'बालकिताबें',
  ]
  async function seed(name: string, createdById: string) {
    const slug = `alias-${randomUUID()}`
    const topic = await insertTestTopic({ name, slug, createdById })
    const [source, community, list] = await Promise.all([
      insertTestRssFeed({ topicId: topic, title: name }),
      insertTestCommunity({ name, createdById }),
      insertTestList({ name, ownerUserId: createdById, visibility: 'public' }),
    ])
    return { topic, source, community: community.id, list: list.id, slug }
  }
  let fixtures: Awaited<ReturnType<typeof seed>>[]
  beforeAll(async () => {
    const owner = await createTestUser()
    fixtures = await Promise.all(names.map(name => seed(`${name} ${scope}`, owner.id)))
  })

  it.each([
    ['credit agricole', [0, 1]],
    ['crédit agricolé', [0, 1]],
    ['agric', [0, 1]],
    ['travel credit', [0]],
    ['travel '.repeat(16), []],
    ['ha', [2]],
    ['wh', [2]],
    ['qu', [2]],
    ['h', [2]],
    ['har', [2]],
    ['arb', [2]],
    ['rb', []],
    ['東京', [2]],
    ['東京 tower', [2]],
    ['東', [2]],
    ['tower', [2, 3]],
    ['ソニー a', []],
    ['Hǎi', [3]],
    ['tówer', [2, 3]],
    ['crédit agricole', [0, 1]],
    ['किताब', [6]],
    ['100％', [4]],
    ['a＿b', [4]],
    ['path＼file', [4]],
    ['100%', [4]],
    ['c++', [4]],
    ['a_b', [4]],
    ['path\\file', [4]],
    ['...', []],
  ] as const)('matches %s in all four searches', async (term, expected) => {
    const query = `${term} ${scope}`
    const [topic, source, community, list] = await Promise.all([
      getTopicIds({ text_search_query: query }),
      searchRssFeeds({ text_search_query: query, is_enabled: null }),
      searchCommunities({ search: query }),
      searchPublicLists(query, { limit: 25 }),
    ])
    const seeded = fixtures
    const results = { topic: topic.results, source, community: community.results, list }
    for (const key of ['topic', 'source', 'community', 'list'] as const) {
      expect
        .soft(results[key].map(row => row.id).toSorted(), key)
        .toEqual(expected.map(i => seeded[i]![key]).toSorted())
    }
  })

  it('matches a distinct slug at a hyphen boundary', async () => {
    const first = fixtures[0]!
    const { results } = await getTopicIds({ text_search_query: `al ${first.slug.slice(6)}` })
    expect(results.map(row => row.id)).toEqual([first.topic])
  })

  it('keeps whole-word matches in the community description', async () => {
    const { id: createdById } = await createTestUser()
    const { id } = await insertTestCommunity({
      createdById,
      name: 'Harbor Club',
      markdown: `Maritime sailing in Boston ${scope}`,
    })
    const whole = await searchCommunities({ search: `maritime ${scope}` })
    const partial = await searchCommunities({ search: `marit ${scope}` })
    const mixed = await searchCommunities({ search: `harbor maritime ${scope}` })
    const phrase = await searchCommunities({ search: `sailing in Boston ${scope}` })
    expect(phrase.results.map(row => row.id)).toEqual([id])
    const ignoredWords = await searchCommunities({ search: `the and ${scope}` })
    expect(ignoredWords.results.map(row => row.id)).toEqual([id])
    expect(mixed.results.map(row => row.id)).toEqual([id])
    expect(whole.results.map(row => row.id)).toEqual([id])
    expect(partial.results).toEqual([])
  })

  it('pages across exact, prefix and substring tiers', async () => {
    const { id } = await createTestUser()
    const search = `Café${scope}`
    const ordered = await Promise.all(
      [search, `${search} More`, `About ${search}`].map(name => seed(name, id)),
    )
    const query = `cafe${scope}`
    const [topics, sources, lists] = await Promise.all([
      getTopicIds({ text_search_query: query }),
      searchRssFeeds({ text_search_query: query, is_enabled: null }),
      searchPublicLists(query, { limit: 10 }),
    ])
    expect(topics.results.map(item => item.id)).toEqual(ordered.map(row => row.topic))
    expect(sources.map(item => item.id)).toEqual(ordered.map(row => row.source))
    expect(lists.map(item => item.id)).toEqual(ordered.map(row => row.list))
    let after: string | undefined
    for (const row of ordered) {
      const page = await searchCommunities({ search: query, limit: 1, after })
      expect(page.results.map(item => item.id)).toEqual([row.community])
      after = page.page_info.end_cursor ?? undefined
    }
  })
})
