import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { readGoldenCases } from '@voucha/test-helpers/data-stores/psql/eval-cases'
import {
  autotaggerGoldenFixtures,
  postClassifierGoldenFixtures,
} from '@voucha/test-helpers/classifier-golden-fixtures'
import { seedGoldenEvals } from './evals.mts'

describe('seedGoldenEvals', () => {
  it('seeds each global suite once with the expected runner keys and priorities', async () => {
    const ids = {
      'autotagger-agent': randomUUID(),
      tagging: randomUUID(),
      'post-classifier': randomUUID(),
    }
    await seedGoldenEvals(ids)
    await seedGoldenEvals(ids)
    const topics = await readGoldenCases(ids['autotagger-agent'])
    const tagging = await readGoldenCases(ids.tagging)
    const posts = await readGoldenCases(ids['post-classifier'])
    expect(topics).toHaveLength(autotaggerGoldenFixtures.length)
    expect(tagging).toHaveLength(autotaggerGoldenFixtures.length)
    expect(posts).toHaveLength(postClassifierGoldenFixtures.length)
    expect(topics.find(row => row.input_snapshot.rss_media_type)).toMatchObject({
      slug: 'autotagger-agent',
      grader_kind: 'topics',
      expected_labels: ['airport-lounges'],
      priority: 'low',
      candidate_snapshot: expect.arrayContaining([
        { key: 'airport-lounges', title: 'Airport lounges', body: '' },
      ]),
    })
    expect(tagging[0]).toMatchObject({ slug: 'tagging', grader_kind: 'classifier' })
    expect(posts.find(row => row.input_snapshot.body.includes('80,000'))).toMatchObject({
      slug: 'post-classifier',
      grader_kind: 'classifier',
      expected_labels: ['topic:selling'],
      priority: 'high',
    })
    expect(posts.find(row => row.expected_labels.includes('topic:vague-post'))?.priority).toBe(
      'medium',
    )
  })
})
