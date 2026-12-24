import type { Post, UpdatePostChanges } from '../services/posts/types.mts'
import { createPost } from '../services/posts/index.mts'
import { getPostByAny } from '../services/posts/get.mts'
import { updatePost } from '../services/posts/update.mts'
import { background } from '@queues/background/queues'
import { randomUUID } from 'node:crypto'
import { expect } from 'vitest'
import { getPostClearanceStatus } from './entities/post-clearance-reads.mts'
import { readAllQueueJobs } from './queue-jobs.mts'
import { createTestUser } from './entities/users.mts'
import { WEB_PROVENANCE } from './entities/content-provenance.mts'

export type ClearanceEditAuthor = Awaited<ReturnType<typeof createTestUser>>

/** The workers a test passes in, so the helpers do not depend on them. */
export type ClearanceEditWorkers = {
  runChecks: (postId: string) => Promise<void>
  runListener: (job: { id: string; contentChanged: boolean }) => Promise<void>
}

export function createClearanceEditHelpers({ runChecks, runListener }: ClearanceEditWorkers) {
  async function readPost(postId: string): Promise<Post> {
    return (await getPostByAny(postId, { readOnly: false })) as Post
  }

  async function approvedPost(
    author: ClearanceEditAuthor,
    input: Record<string, unknown> = { post_type: 'discussion' },
  ): Promise<Post> {
    const created = await createPost(author, WEB_PROVENANCE, {
      title: `Edit clearance ${randomUUID()}`,
      markdown: `Original text ${randomUUID()}`,
      ...input,
    } as Parameters<typeof createPost>[2])
    await runChecks(created!.id)
    await expect(getPostClearanceStatus(created!.id)).resolves.toBe('approved')
    return readPost(created!.id)
  }

  /** Edits, then runs the listener job that edit enqueued and, unless held back, both checks. */
  async function editPost(
    author: ClearanceEditAuthor,
    post: Post,
    changes: UpdatePostChanges,
    { checks = true }: { checks?: boolean } = {},
  ): Promise<Post> {
    const before = new Set((await readAllQueueJobs(background)).map(job => job.id))
    await updatePost(author, await readPost(post.id), changes)
    for (const job of await readAllQueueJobs(background)) {
      const data = job.data as { id?: string; contentChanged?: boolean }
      if (before.has(job.id) || data.id !== post.id || data.contentChanged === undefined) continue
      await runListener({ id: post.id, contentChanged: data.contentChanged })
      if (checks) await runChecks(post.id)
    }
    return readPost(post.id)
  }

  return { approvedPost, editPost, readPost }
}
