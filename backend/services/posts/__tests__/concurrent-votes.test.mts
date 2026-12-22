import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUser,
  createTestUserWithAge,
  makeRandomEmbedding,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { embeddingCopyFile } from '@voucha/test-helpers/embedding-copy-file'
import {
  getEmbeddingsJoinForPost,
  setPostEmbeddingContentOnlySha256,
} from '@voucha/test-helpers/entities/embeddings'
import {
  attemptConcurrentEdit,
  commitConcurrentVote,
} from '@voucha/test-helpers/entities/post-edit-race'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { getTestPostVoteIds } from '@voucha/test-helpers/vote-retention-fixtures'
import { applyBatchUpdates } from '../../embeddings-batch/orchestrator/save.mts'
import { createPost } from '../create.mts'
import { getPostByAny } from '../get.mts'
import { updatePost } from '../update.mts'

async function createScene() {
  const creator = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  const voter = await createTestUser()
  const post = await createPost(creator, WEB_PROVENANCE, {
    post_type: 'discussion',
    title: 'Original title',
  })
  return { creator, post, voter }
}

// Compete before the first writer's UPDATE itself could exclude other editors.
async function competeAfterRead(
  marker: string,
  postId: string,
  voterId: string,
  run: () => Promise<unknown>,
) {
  const restore = afterPostgresTransactionQueryForTest(
    marker,
    values =>
      values.some(value => (Array.isArray(value) ? value.includes(postId) : value === postId)),
    async () => {
      await commitConcurrentVote(postId, voterId)
      await expect(attemptConcurrentEdit(postId)).rejects.toMatchObject({ code: '55P03' })
    },
  )
  try {
    await run()
  } finally {
    restore()
  }
  expect(await getTestPostVoteIds(postId, voterId)).toHaveLength(1)
}

describe('votes during post writes', () => {
  it('accepts a vote while an embedding batch excludes a competing edit', async () => {
    const { post, voter } = await createScene()
    const hash = randomBytes(32)
    await setPostEmbeddingContentOnlySha256(post.id, hash)
    const file = await embeddingCopyFile('posts', [
      {
        entity_id: post.id,
        content_sha256: hash,
        embedding: makeRandomEmbedding(),
        input_token_count: 7,
      },
    ])
    await competeAfterRead('applyBatchUpdates lockRows', post.id, voter.id, () =>
      applyBatchUpdates('posts', file),
    )
    expect(await getEmbeddingsJoinForPost(post.id)).toHaveLength(1)
    expect((await getPostByAny(post.id))?.title).toBe('Original title')
  })

  it('accepts a vote while an editor excludes a competing edit', async () => {
    const { creator, post, voter } = await createScene()
    await competeAfterRead('updatePost.lock', post.id, voter.id, () =>
      updatePost(creator, post, { title: 'Edited title' }),
    )
    expect((await getPostByAny(post.id))?.title).toBe('Edited title')
  })
})
