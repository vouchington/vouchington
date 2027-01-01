import type { Post, UpdatePostChanges } from '../services/posts/types.mts'
import { createPost } from '../services/posts/index.mts'
import { getPostByAny } from '../services/posts/get.mts'
import { updatePost } from '../services/posts/update.mts'
import { setPostClearanceStatus } from '../services/post-clearance/set-status.mts'
import { beginTransaction, read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  approveModerationAppeal,
  createModerationAppeal,
  parseCreateModerationAppealInput,
  sendApprovedModerationAppealResolution,
  updateModerationAppealDraft,
} from '../services/moderation-appeals/index.mts'
import { resolveModerationAppealAccept } from '../services/moderation-appeals/resolve.mts'
import { waitForBlockedTestWriters } from './postgres-lock-wait.mts'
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
    let listened = 0
    for (const job of await readAllQueueJobs(background)) {
      const data = job.data as { id?: string; contentChanged?: boolean }
      if (before.has(job.id) || data.id !== post.id || data.contentChanged === undefined) continue
      listened += 1
      await runListener({ id: post.id, contentChanged: data.contentChanged })
      if (checks) await runChecks(post.id)
    }
    // The edit must have enqueued a listener job, or nothing here ran it.
    expect(listened).toBeGreaterThan(0)
    return readPost(post.id)
  }

  return { approvedPost, editPost, readPost }
}

/** Starts `check` while a proof-expiry rejection holds the post, then commits the rejection. */
export async function runWhileRejectionCommits(postId: string, check: () => Promise<void>) {
  await using holder = await beginTransaction()
  const reason = { reasonCode: 'proof_deadline_expired' }
  await setPostClearanceStatus(postId, 'rejected', null, { query: holder }, {}, reason)
  const checking = check()
  await waitForBlockedTestWriters(holder, '/* checkPostClearance', 1)
  await holder.commit()
  await checking
}

/** The author appeals a platform removal. */
export async function openPostRemovalAppeal(author: ClearanceEditAuthor, postId: string) {
  const input = parseCreateModerationAppealInput({
    target_type: 'removal',
    target_id: postId,
    appeal_reason: 'This removal was a mistake.',
  })
  const { appeal } = await createModerationAppeal(author, WEB_PROVENANCE, input)
  return appeal.id
}

/** Staff answer the appeal and accept it, through the appeal services. */
export async function acceptPostRemovalAppeal(staff: ClearanceEditAuthor, appealId: string) {
  await updateModerationAppealDraft(staff.id, appealId, { publicResponse: 'You were right.' })
  await approveModerationAppeal(staff.id, appealId, 'You were right.')
  await sendApprovedModerationAppealResolution(staff.id, appealId)
  await resolveModerationAppealAccept(staff, appealId, 'staff_or_user')
}

/** When a community rule last acted on the post's review. */
export async function readTestAutomodFlaggedAt(postId: string): Promise<Date | null> {
  const { rows } = await read<{ automod_flagged_at: Date | null }>(
    sql`/* readTestAutomodFlaggedAt */
    SELECT automod_flagged_at FROM community_post_reviews WHERE post_id = ${postId} LIMIT 1
  `,
  )
  return rows[0]?.automod_flagged_at ?? null
}
