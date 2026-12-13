import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { background } from '@queues/background/queues'
import {
  IMAGE_DELETION_RECOVER_JOB,
  IMAGE_DELETION_PAGE_JOB,
  type ImageDeletionPageData,
} from '@queues/background/enqueues/image-deletion-jobs'
import { readAllQueueJobs } from './queue-jobs.mts'
import { approveTestPost } from './entities/post-clearance.mts'
import { createTestUserDirect } from './entities/users-direct.mts'
import { getPostModerationResetState } from './entities/post-moderation-reads.mts'
import { insertTestImage } from './entities/images-insert.mts'
import { insertTestPost } from './entities/posts.mts'
import { insertTestPostImage } from './entities/images-post-placements.mts'
import { markImageQuarantinePending } from './entities/image-safety.mts'
import { afterPostgresTransactionQueryForTest } from './injected-postgres-transactions.mts'
import { rejectQuery } from './injected-failures.mts'

/** Snapshot root admissions without counting scoped fixture or continuation jobs. */
export async function readImageDeletionRootRecoveryJobIds(): Promise<string[]> {
  return (await readAllQueueJobs(background))
    .flatMap(job => {
      const data = job.data as { imageIds?: readonly string[]; afterId?: string }
      return job.name === IMAGE_DELETION_RECOVER_JOB.name && !data.imageIds && !data.afterId
        ? [job.id]
        : []
    })
    .toSorted()
}

/** Identical post content makes paged and single-page deletion outcomes comparable. */
export async function createImageDeletionFixture(postCount = 3) {
  const user = await createTestUserDirect()
  const imageId = await insertTestImage(user!.id)
  const postIds: string[] = []
  for (const ordinal of Array.from({ length: postCount }, (_, index) => index)) {
    const postId = await insertTestPost({
      title: `Image deletion ${ordinal}`,
      slug: `image-deletion-${randomUUID()}`,
      markdown: 'A shared image is removed from this post.',
      createdById: user!.id,
      clearanceStatus: 'pending',
    })
    await insertTestPostImage({ postId, imageId, caption: 'Deleted shared image' })
    await approveTestPost(postId)
    postIds.push(postId)
  }
  return { imageId, postIds: postIds.toSorted() }
}

/** Fail a real page transaction before its post hash write, leaving rollback to PostgreSQL. */
export function failingImageDeletionTransaction() {
  return async (...args: Parameters<typeof beginTransaction>) =>
    rejectQuery(
      await beginTransaction(...args),
      statement => /UPDATE posts\s+SET llm_moderation_content_sha256/.test(statement),
      'injected middle deletion page failure',
    )
}

/** Simulate a lost listener admission acknowledgement after the page has already committed. */
export function failingImageDeletionAcknowledgement() {
  return async (...args: Parameters<typeof beginTransaction>) =>
    rejectQuery(
      await beginTransaction(...args),
      statement => statement.includes('DELETE FROM image_deletion_post_updates'),
      'injected deletion admission acknowledgement failure',
    )
}

/** Quarantine wins after entry lookup but before the deletion fence acquires its asset lock. */
export function quarantineBeforeImageDeletionTransaction(imageId: string) {
  let marked = false
  return async (...args: Parameters<typeof beginTransaction>) => {
    if (!marked) {
      await markImageQuarantinePending(imageId)
      marked = true
    }
    return beginTransaction(...args)
  }
}

/** Capture statements by transaction while preserving real commit and disposal behavior. */
export function captureImageDeletionTransactions() {
  const statements: string[][] = []
  return {
    statements,
    beginTransaction: async (...args: Parameters<typeof beginTransaction>) => {
      const transaction = await beginTransaction(...args)
      const captured: string[] = []
      statements.push(captured)
      return new Proxy(transaction, {
        apply(target, thisArgument, argumentsList: Parameters<typeof transaction>) {
          const [input] = argumentsList
          captured.push(typeof input === 'string' ? input : input.text)
          return Reflect.apply(target, thisArgument, argumentsList)
        },
      })
    },
  }
}

export async function readImageDeletionPostOutcome(postId: string) {
  const state = await getPostModerationResetState(postId)
  if (!state) throw new Error('Owned deletion fixture post disappeared')
  return state
}

/** Select exactly the next owned retirement continuation without running a worker or polling. */
export async function getNextTestImageDeletionRetirementPage(
  imageId: string,
  processed: Set<string>,
): Promise<ImageDeletionPageData> {
  const jobs = (await readAllQueueJobs(background)).filter(
    job =>
      job.name === IMAGE_DELETION_PAGE_JOB.name &&
      (job.data as ImageDeletionPageData).imageId === imageId &&
      (job.data as ImageDeletionPageData).retirement?.family === 'post' &&
      !processed.has(job.id),
  )
  if (jobs.length !== 1) throw new Error('Expected exactly one owned retirement continuation')
  processed.add(jobs[0]!.id)
  return jobs[0]!.data as ImageDeletionPageData
}

/** Hold the deletion snapshot until the edit queues behind it or commits first. */
export async function raceDeletionWithEdit(
  postId: string,
  remove: () => Promise<void>,
  edit: () => Promise<unknown>,
) {
  const race: { editing?: Promise<[PromiseSettledResult<unknown>]> } = {}
  const restore = afterPostgresTransactionQueryForTest(
    'processImageDeletionPage:inputs',
    values => values.some(value => Array.isArray(value) && value.includes(postId)),
    async query => {
      let finished = false
      race.editing = Promise.allSettled([edit()])
      void race.editing.then(() => {
        finished = true
      })
      const deadline = performance.now() + 2000
      while (performance.now() < deadline) {
        if (finished) return
        const { rowCount } = await query(`/* waitForDeletionBlockedEdit */
          SELECT 1 FROM pg_locks
          WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
          LIMIT 1`)
        if (rowCount) return
      }
      throw new Error('Post edit did not reach deletion lock')
    },
  )
  try {
    await remove()
  } finally {
    restore()
    await race.editing
  }
  if (!race.editing) throw new Error('Deletion never read moderation inputs')
  const [result] = await race.editing
  if (result.status === 'rejected') throw result.reason
}
