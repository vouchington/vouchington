import { describe, it, expect, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, createTestTopic, makeRandomEmbedding } from '@voucha/test-helpers'
import {
  getTopicEmbeddingData,
  updateTopicEmbeddingData,
} from '@voucha/test-helpers/entities/topics'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { evalConfig } from '@services/evals/config'
import { removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'

const path = '/api/v1/embedding-calibration'
const field = 'topic_distance'

async function seedTopics() {
  const embedding = makeRandomEmbedding()
  for (let i = 0; i < 2; i++) {
    const topic = await createTestTopic()
    await updateTopicEmbeddingData({
      topicId: topic.id,
      inputSha256: (
        (await getTopicEmbeddingData(topic.id)) as { gemini_embedding_2_content_sha256: Buffer }
      ).gemini_embedding_2_content_sha256,
      embedding,
      tokens: 1,
    })
  }
}

describe('admin embedding calibration', () => {
  it('rejects an authenticated non-admin before sampling', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    await request.post(`${path}/samples`).send({ field }).expect(403)
  })
  it('records human decisions separately from initial hints', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true, max_cases: 6 }),
    )
    const request = createRequest()
    await request.authenticateAs(await createTestUser({ administrator: true }))
    const initial = await request.get(path).query({ field }).expect(200)
    expect(initial.body.setId).toBeNull()
    await seedTopics()
    const sample = await request.post(`${path}/samples`).send({ field }).expect(200)
    onTestFinished(async () => {
      await removeEvalSet(sample.body.setId)
    })
    const pair = sample.body.rows[0]
    expect(pair.label).toBeNull()
    const labelled = await request
      .post(`${path}/labels`)
      .send({ field, id: pair.id, label: 'same' })
      .expect(200)
    expect(labelled.body.rows).toContainEqual(
      expect.objectContaining({ id: pair.id, label: 'same' }),
    )

    const threshold = labelled.body.suggestion.threshold
    expect(threshold).toBeGreaterThan(0)
    const apply = (value: number) =>
      request.post(path).send({ field, action: 'apply', threshold: value })
    await apply(0).expect(409)
    onTestFinished(async () => {
      await request
        .patch('/api/v1/dynamic-config/namespaces/embedding-thresholds')
        .send({ config: { topic_distance: initial.body.current } })
        .expect(200)
    })
    const result = await apply(threshold).expect(200)
    expect(result.body.current).toBe(threshold)
    const refreshed = await request.post(path).send({ field, action: 'read' }).expect(200)
    expect(refreshed.body.current).toBe(threshold)
  })
})
