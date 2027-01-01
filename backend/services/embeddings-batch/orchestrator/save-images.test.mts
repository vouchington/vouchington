import { embeddingCopyFile } from '@voucha/test-helpers/embedding-copy-file'
import { withCapturedTestQueries } from '@voucha/test-helpers/query-capture'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestUserDirect,
  getImageEmbeddingState,
  insertTestImageWithSha256,
  makeRandomEmbedding,
} from '@voucha/test-helpers'
import { applyImageBatchUpdates } from './save-images.mts'

describe('applyImageBatchUpdates', () => {
  it('returns no IDs for an empty COPY stream', async () => {
    expect(await applyImageBatchUpdates(await embeddingCopyFile('images', []))).toEqual([])
  })

  it('writes embedding and marks image updated for a single item', async () => {
    const user = await createTestUserDirect()
    const { id: imageId, sha256 } = await insertTestImageWithSha256(user.id)

    const result = await applyImageBatchUpdates(
      await embeddingCopyFile('images', [
        { entity_id: imageId, image_sha_256: sha256, embedding: makeRandomEmbedding() },
      ]),
    )

    expect(result).toContain(imageId)
    const state = await getImageEmbeddingState(imageId)
    expect(state?.gemini_embedding_2_embedding_created_at).not.toBeNull()
  })

  it('handles multiple items and returns all updated image ids', async () => {
    const user = await createTestUserDirect()
    const [imgA, imgB] = await Promise.all([
      insertTestImageWithSha256(user.id),
      insertTestImageWithSha256(user.id),
    ])

    const file = await embeddingCopyFile('images', [
      { entity_id: imgA.id, image_sha_256: imgA.sha256, embedding: makeRandomEmbedding() },
      { entity_id: imgB.id, image_sha_256: imgB.sha256, embedding: makeRandomEmbedding() },
      { entity_id: randomUUID(), image_sha_256: imgA.sha256, embedding: makeRandomEmbedding() },
    ])
    const { result, queries } = await withCapturedTestQueries(() => applyImageBatchUpdates(file))

    expect(result.toSorted()).toEqual([imgA.id, imgB.id].toSorted())
    const statements = queries.filter(q => q.text.includes('/* applyImageBatchUpdates'))
    expect(statements).toHaveLength(2)
    expect(statements[1]!.values).toEqual([])
    const [stateA, stateB] = await Promise.all([
      getImageEmbeddingState(imgA.id),
      getImageEmbeddingState(imgB.id),
    ])
    expect(stateA?.gemini_embedding_2_embedding_created_at).not.toBeNull()
    expect(stateB?.gemini_embedding_2_embedding_created_at).not.toBeNull()
  })

  it('skips images whose sha_256 does not match any item', async () => {
    const user = await createTestUserDirect()
    const { id: imageId } = await insertTestImageWithSha256(user.id)
    const { sha256: wrongSha256 } = await insertTestImageWithSha256(user.id)

    const result = await applyImageBatchUpdates(
      await embeddingCopyFile('images', [
        { entity_id: imageId, image_sha_256: wrongSha256, embedding: makeRandomEmbedding() },
      ]),
    )

    expect(result).toEqual([])
    const state = await getImageEmbeddingState(imageId)
    expect(state?.gemini_embedding_2_embedding_created_at).toBeNull()
  })
})
