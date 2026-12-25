import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  getLanguageDetectionStateForTest,
  insertLanguageDetectionTopicForTest,
} from '@voucha/test-helpers'
import { mergeTopicForTest } from '@voucha/test-helpers/entities/topics/deletion'
import { writeLanguageDetectionResults } from '../write-results.mts'

describe('writeLanguageDetectionResults merged topics', () => {
  it('writes the live topic and skips the merged one', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID()
    const sourceName = `Detection source ${suffix}`
    const destinationName = `Detection destination ${suffix}`
    const [sourceId, destinationId] = await Promise.all([
      insertLanguageDetectionTopicForTest({
        createdById: user.id,
        name: sourceName,
        slug: `detection-source-${suffix}`,
      }),
      insertLanguageDetectionTopicForTest({
        createdById: user.id,
        name: destinationName,
        slug: `detection-destination-${suffix}`,
      }),
    ])
    await mergeTopicForTest(sourceId, destinationId, user.id)
    const result = {
      detectedLanguage: 'en',
      contentSha256: Buffer.alloc(32, 1),
      inputSha256: Buffer.alloc(32, 2),
      resultsJson: '[]',
      markdown: '',
    }

    const updatedIds = await writeLanguageDetectionResults({
      table: 'topics',
      rows: [
        { ...result, id: sourceId, name: sourceName },
        { ...result, id: destinationId, name: destinationName },
      ],
    })

    expect(updatedIds).toEqual([destinationId])
    const source = await getLanguageDetectionStateForTest('topics', sourceId)
    expect(source.lingua_rs_detected_language).toBeNull()
  })
})
