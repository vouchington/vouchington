import { createHash } from 'node:crypto'
import { enqueueBulkReactivatingFinished } from '@data-stores/valkey-glide-mq/enqueue-or-reactivate'
import type { JobOptions } from 'glide-mq'
import {
  awaitReportedEnqueueAdmission,
  createBackgroundBulkEnqueue,
  createBackgroundEnqueue,
} from '@queues/background/enqueues'
import type {
  DeliverActivityData,
  DistributeActivityData,
  RecoverDistributionsData,
  SyncPostData,
} from '@queues/background/enqueues/activitypub-domain'
import {
  ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
  ACTIVITYPUB_DISTRIBUTE_ACTIVITY_JOB,
  ACTIVITYPUB_RECOVER_DISTRIBUTIONS_JOB,
  ACTIVITYPUB_SYNC_POST_JOB,
} from '@queues/background/enqueues/activitypub-jobs'
import { background } from '@queues/background/queues'

export type { DistributeActivityData, RecoverDistributionsData, SyncPostData }

type PublishedActivity = Exclude<DeliverActivityData, { activityType: 'Accept' }>

// Doubling from two seconds, the last retry comes about 18 hours after the first try, so a server that
// is down for a few hours still hears about a deletion.
const PUBLISHED_ACTIVITY_ATTEMPTS = 16

const addDistributionPage = createBackgroundEnqueue(ACTIVITYPUB_DISTRIBUTE_ACTIVITY_JOB)
export const enqueueRecoverDistributions = createBackgroundEnqueue(
  ACTIVITYPUB_RECOVER_DISTRIBUTIONS_JOB,
)

/** `changeId` names the change, so a repeat of the same publication job adds nothing. */
export const enqueueBulkSyncPosts = createBackgroundBulkEnqueue(
  ACTIVITYPUB_SYNC_POST_JOB,
  ({ postId, changeId }: SyncPostData & { changeId: string }) => ({
    data: { postId },
    opts: { jobId: `ap-sync__${postId}__${changeId}` },
  }),
)

export const enqueueBulkDeliverPublishedActivity = createBackgroundBulkEnqueue(
  ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
  (data: PublishedActivity) => ({
    data,
    opts: {
      attempts: PUBLISHED_ACTIVITY_ATTEMPTS,
      jobId: publishedActivityJobId(data),
    },
  }),
)

/** Followers on one server share its inbox and may fall on different pages. */
function publishedActivityJobId(data: PublishedActivity): string {
  return `ap-send__${data.activityId}__${hashInbox(data.inboxUrl)}`
}

/** Sends a goodbye again when an earlier try has ended: the recorded server is still owed one. */
export function enqueueBulkDeliverFarewells(
  inputs: Extract<PublishedActivity, { activityType: 'Leave' }>[],
) {
  return enqueueBulkReactivatingFinished({
    queue: background,
    inputs,
    jobIdOf: publishedActivityJobId,
    enqueueBulk: enqueueBulkDeliverPublishedActivity,
  })
}

function hashInbox(inboxUrl: string): string {
  return createHash('sha256').update(inboxUrl).digest('hex').slice(0, 32)
}

export function distributionJobId(data: DistributeActivityData): string {
  const subject = data.kind === 'post' ? `post__${data.activityId}` : `farewell__${data.userId}`
  return `ap-distribute__${subject}__${data.page ?? 0}`
}

const addDistributions = createBackgroundBulkEnqueue(
  ACTIVITYPUB_DISTRIBUTE_ACTIVITY_JOB,
  (data: DistributeActivityData) => ({ data, opts: { jobId: distributionJobId(data) } }),
)

/** Starts distributions, again when an earlier run of the same one has already finished. */
export function enqueueBulkDistributeActivity(inputs: DistributeActivityData[]) {
  return enqueueBulkReactivatingFinished({
    queue: background,
    inputs,
    jobIdOf: distributionJobId,
    enqueueBulk: addDistributions,
  })
}

/** Continues a distribution. Its page ids repeat when it is run again, like those of its start. */
export function enqueueDistributionPage(
  input: DistributeActivityData,
  options: Partial<JobOptions>,
) {
  return enqueueBulkReactivatingFinished({
    queue: background,
    inputs: [input],
    jobIdOf: distributionJobId,
    enqueueBulk: async ([data]) => {
      const job = data && (await addDistributionPage(data, options))
      return job ? [job] : []
    },
  })
}

/** The hourly recovery repairs a lost enqueue, so leaving never fails because of this. */
export function enqueueFarewellBestEffort(userId: string): Promise<void> {
  return awaitReportedEnqueueAdmission(() =>
    enqueueBulkDistributeActivity([{ kind: 'farewell', userId }]),
  )
}
