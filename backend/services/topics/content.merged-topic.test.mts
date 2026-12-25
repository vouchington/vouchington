import { describe, expect, it } from 'vitest'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import {
  getTopicEmbeddingContentHashForTest,
  mergeTopicForTest,
} from '@voucha/test-helpers/entities/topics/deletion'
import { createTopicEmbeddingContent, updateTopicEmbeddingContentHash } from './content.mts'

describe('updateTopicEmbeddingContentHash merged topics', () => {
  it('stores the hash on the destination, not on the merged source', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID()
    const [source, destination] = await Promise.all([
      createTestTopic({ user, name: `Hash source ${suffix}` }),
      createTestTopic({ user, name: `Hash destination ${suffix}` }),
    ])
    await mergeTopicForTest(source.id, destination.id, user!.id)
    const sourceBefore = await getTopicEmbeddingContentHashForTest(source.id)

    await updateTopicEmbeddingContentHash(source.id)

    const expected = createTopicEmbeddingContent({
      name: destination.name,
      aliases: destination.aliases,
      markdown: destination.markdown,
    }).content_sha256
    expect(await getTopicEmbeddingContentHashForTest(destination.id)).toEqual(expected)
    expect(await getTopicEmbeddingContentHashForTest(source.id)).toEqual(sourceBefore)
    expect(sourceBefore).not.toEqual(expected)
  })
})
