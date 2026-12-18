import { overlapEvalSample, removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createHash } from 'node:crypto'
import { createTestTopic, createTestUser, makeRandomEmbedding } from '@voucha/test-helpers'
import {
  editTestTopicContent,
  getTopicEmbeddingData,
  updateTopicEmbeddingData,
} from '@voucha/test-helpers/entities/topics'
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
      first_hash: Buffer.alloc(32),
      second_hash: Buffer.alloc(32),
    }))
    const reverse = { ...rows[2]!, anchor: '2', target: 'a', hint: true }
    expect(sampleBands([rows[2]!, reverse], 0.5, 2, true)).toEqual([rows[2], reverse])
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
      overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true, max_cases: 10 }),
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
        inputSha256: (
          (await getTopicEmbeddingData(topic.id)) as { gemini_embedding_2_content_sha256: Buffer }
        ).gemini_embedding_2_content_sha256,
        embedding,
        tokens: 10,
      })
    }
    const pair = (await candidates('topic_distance')).find(
      row => ids.includes(row.anchor) && ids.includes(row.target),
    )
    expect(pair?.distance).toBeCloseTo(0)
    expect([pair?.anchor, pair?.target]).toEqual(ids.toSorted())
    const admin = await createTestUser({ administrator: true })
    const field = 'search_distance'
    const first = await calibration(admin.id, { field, action: 'sample' })
    onTestFinished(async () => {
      await removeEvalSet(first.setId!)
    })
    const example = first.rows[0]!
    expect(example.label).toBeNull()
    const labelled = await calibration(admin.id, {
      field,
      action: 'label',
      id: example.id,
      label: 'same',
    })
    expect(labelled.rows.find(row => row.id === example.id)?.label).toBe('same')
    const replace = () => calibration(admin.id, { field, action: 'sample' })
    await expect(
      calibration(admin.id, { field, action: 'sample' }, overlapEvalSample(first.setId!, replace)),
    ).rejects.toMatchObject({ status: 409, cause: { code: '40001' } })
    const refreshed = await calibration(admin.id, { field, action: 'read' })
    expect(refreshed.rows.find(row => row.id === example.id)?.label).toBe('same')
    const edited = ids[1]!
    await editTestTopicContent(
      edited,
      `Edited ${edited}`,
      createHash('sha256').update(edited).digest(),
    )
    expect(
      (await candidates(field)).some(row => row.anchor === edited || row.target === edited),
    ).toBe(false)
    const read = await calibration(admin.id, { field, action: 'read' })
    expect(read.rows.some(row => row.id === example.id)).toBe(false)
    await expect(
      calibration(admin.id, { field, action: 'label', id: example.id, label: 'different' }),
    ).rejects.toMatchObject({ status: 404 })
    for (const name of ['story_distance', 'spam_similarity', 'ban_evasion_similarity'] as const) {
      const pairs = await candidates(name)
      expect(pairs.length).toBeLessThanOrEqual(10)
    }
  })
})
