import { createHash } from 'node:crypto'
import { describe, it, expect, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, createTestTopic, makeRandomEmbedding } from '@voucha/test-helpers'
import { updateTopicEmbeddingData } from '@voucha/test-helpers/entities/topics'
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
      inputSha256: createHash('sha256').update(topic.id).digest(),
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
    await request.post(path).send({ field, action: 'sample' }).expect(403)
  })
  it('records human decisions separately from initial hints', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true, max_cases: 6 }),
    )
    const request = createRequest()
    await request.authenticateAs(await createTestUser({ administrator: true }))
    const initial = await request.post(path).send({ field, action: 'read' }).expect(200)
    expect(initial.body.setId).toBeNull()
    await seedTopics()
    const sample = await request.post(path).send({ field, action: 'sample' }).expect(200)
    onTestFinished(async () => {
      await removeEvalSet(sample.body.setId)
    })
    const pair = sample.body.rows[0]
    expect(pair.label).toBeNull()
    const labelled = await request
      .post(path)
      .send({ field, action: 'label', id: pair.id, label: 'same' })
      .expect(200)
    expect(labelled.body.rows).toContainEqual(
      expect.objectContaining({ id: pair.id, label: 'same' }),
    )
  })
})
