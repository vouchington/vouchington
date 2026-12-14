import { describe, expect, it, onTestFinished } from 'vitest'
import { createHash } from 'node:crypto'
import { createTestTopic, createTestUser, makeRandomEmbedding } from '@voucha/test-helpers'
import { updateTopicEmbeddingData } from '@voucha/test-helpers/entities/topics'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { evalConfig } from './config.mts'
import { sampleBands, candidates } from './calibration-sampling.mts'
import { calibration } from './calibration.mts'

describe('calibration sampling', () => {
  it('samples two uncertain pairs per tail pair and removes reversed duplicates', () => {
    const rows = [0.1, 0.2, 0.49, 0.51, 0.9, 0.99].map((distance, i) => ({
      distance,
      anchor: 'a',
      target: String(i),
      rank: i + 1,
      hint: null,
    }))
    expect(
      sampleBands([...rows, { ...rows[2]!, anchor: '2', target: 'a' }], 0.5, 4).map(
        r => r.distance,
      ),
    ).toEqual([0.49, 0.51, 0.1, 0.9])
    expect(sampleBands([...rows, { ...rows[2]!, anchor: '2', target: 'a' }], 0.5, 10)).toHaveLength(
      6,
    )
  })
  it('uses stored topic vectors and rejects non-admin access', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true, max_cases: 10 }),
    )
    const user = await createTestUser()
    await expect(
      calibration(user.id, { field: 'topic_distance', action: 'sample' }),
    ).rejects.toMatchObject({ status: 403 })
    const embedding = makeRandomEmbedding()
    const ids: string[] = []
    for (let i = 0; i < 2; i++) {
      const topic = await createTestTopic({ user })
      ids.push(topic.id)
      await updateTopicEmbeddingData({
        topicId: topic.id,
        inputSha256: createHash('sha256').update(topic.id).digest(),
        embedding,
        tokens: 10,
      })
    }
    const pair = (await candidates('topic_distance')).find(
      row => ids.includes(row.anchor) && ids.includes(row.target),
    )
    expect(pair?.distance).toBeCloseTo(0)
  })
})
