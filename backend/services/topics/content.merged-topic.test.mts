import { describe, expect, it } from 'vitest'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import { getTopicEmbeddingReference } from '@voucha/test-helpers/entities/embeddings'
import { mergeTopicForTest } from '@voucha/test-helpers/entities/topics/deletion'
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
    const sourceBefore = await getTopicEmbeddingReference(source.id)

    await updateTopicEmbeddingContentHash(source.id)

    const expected = createTopicEmbeddingContent({
      name: destination.name,
      aliases: [],
    }).content_sha256
    expect(await getTopicEmbeddingReference(destination.id)).toMatchObject({
      gemini_embedding_2_content_sha256: expected,
    })
    expect(await getTopicEmbeddingReference(source.id)).toEqual(sourceBefore)
    expect(sourceBefore.gemini_embedding_2_content_sha256).not.toEqual(expected)
  })
})
