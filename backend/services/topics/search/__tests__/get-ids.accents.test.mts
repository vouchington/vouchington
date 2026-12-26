import { randomUUID } from 'node:crypto'
import { createTestUser, insertTestTopic } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'
import { getTopicIds } from '../get-ids.mts'

describe('topic text search', () => {
  it('ranks accented topic prefixes ahead of substring matches regardless of typed accents', async () => {
    const { id: createdById } = await createTestUser()
    const slug = `credit-agricole-${randomUUID()}`
    const slugs = [slug, `about-${slug}`]
    const first = await insertTestTopic({
      name: `Crédit Agricole ${randomUUID()}`,
      slug,
      createdById,
    })
    const second = await insertTestTopic({
      name: `About Credit Agricole ${randomUUID()}`,
      slug: slugs[1]!,
      createdById,
    })
    for (const text_search_query of ['credit agricole', 'crédit agricole', 'credit agricolé']) {
      const { results } = await getTopicIds({ text_search_query, slugs, sort: 'relevance' })
      expect
        .soft(
          results.map(row => row.id),
          text_search_query,
        )
        .toEqual([first, second])
    }
  })

  it('keeps symbols literal and skips empty slug matches', async () => {
    const { id: createdById } = await createTestUser()
    const slug = `symbols-${randomUUID()}`
    const other = `c-100percent-${randomUUID()}`
    const slugs = [slug, other]
    const id = await insertTestTopic({ name: `100% C++ ${randomUUID()}`, slug, createdById })
    await insertTestTopic({ name: `1000 cats ${randomUUID()}`, slug: other, createdById })
    for (const text_search_query of ['c++', '100%', '...', '東京']) {
      const { results } = await getTopicIds({ text_search_query, slugs })
      expect(results.map(row => row.id)).toEqual(
        ['c++', '100%'].includes(text_search_query) ? [id] : [],
      )
    }
  })

  it('does not search for the remaining words when some letters have no slug form', async () => {
    const { id: createdById } = await createTestUser()
    const slug = `hi-tower-${randomUUID()}`
    const id = await insertTestTopic({ name: `Hi Tower ${randomUUID()}`, slug, createdById })
    for (const [text_search_query, expected] of [
      ['東京 tower', []],
      ['ソニー a', []],
      ['Hǎi', []],
      ['tówer', [id]],
    ] as const) {
      const { results } = await getTopicIds({ text_search_query, slugs: [slug] })
      expect
        .soft(
          results.map(row => row.id),
          text_search_query,
        )
        .toEqual(expected)
    }
  })
})
