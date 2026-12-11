import { describe, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { lockDelegatedPostThread } from '@services/posts/delegated-write-locks'

describe('post proof writer contention', () => {
  it('returns a retryable conflict when another writer holds the post', async () => {
    const author = await createTestUser()
    const postId = await insertTestPost({
      createdById: author.id,
      slug: `proof-lock-${crypto.randomUUID()}`,
      title: 'Proof lock test',
      markdown: 'Post evidence stays private.',
    })
    const request = createRequest()
    await request.authenticateAs(author)
    const proofPath = `/api/v1/posts/${postId}/proof`
    const contentBase64 = Buffer.from('%PDF-1.7\n%%EOF\n').toString('base64')
    await withPostgresTransactionForTest(async query => {
      await lockDelegatedPostThread(postId, { query })
      await request.post(proofPath).send({ contentBase64 }).expect(409)
    })
    await request.post(proofPath).send({ contentBase64 }).expect(204)
  })
})
