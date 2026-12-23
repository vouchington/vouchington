import {
  createBulkEnqueueFunction as createGlideMqBulkEnqueueFunction,
  createEnqueueFunction as createGlideMqEnqueueFunction,
} from '@data-stores/valkey-glide-mq'
import type { Job, JobOptions } from 'glide-mq'
import type { EnqueueReturnType } from '@voucha/types'
import type {
  EmailJobs,
  EmailJobInput,
  ProcessSendAccountSecurityEmailVariables,
  ProcessSendCommunityApplicationDecisionEmailVariables,
  ProcessSendCommunityInviteEmailVariables,
  ProcessSendCommunityOwnershipTransferEmailVariables,
  ProcessSendCommunityRoleChangeEmailVariables,
  ProcessSendDataExportReadyEmailVariables,
  ProcessSendEmailAddressLoginTokenVariables,
  ProcessSendEmailVerificationTokenVariables,
  ProcessSendReauthenticationTokenVariables,
  ProcessSendWelcomeEmailVariables,
  ProcessSendCopyrightNoticeEmailVariables,
} from './types.mts'
import { QUEUE_NAME } from './config.mts'
import { emails } from './queues.mts'

export const enqueueSendCommunityInviteEmail =
  createEnqueueFunction<ProcessSendCommunityInviteEmailVariables>('processSendCommunityInviteEmail')

export const enqueueSendEmailAddressLoginToken =
  createEnqueueFunction<ProcessSendEmailAddressLoginTokenVariables>(
    'processSendEmailAddressLoginToken',
  )

const enqueueSendDataExportReadyEmailJob = createGlideMqEnqueueFunction<
  { input: EmailJobInput; variables: ProcessSendDataExportReadyEmailVariables },
  'processSendDataExportReadyEmail'
>({
  queue: emails,
  queueName: QUEUE_NAME,
  jobName: 'processSendDataExportReadyEmail',
  sensitive: true,
})

/** One notification per export request. The processor loads the row and signs the download URL. */
export function enqueueSendDataExportReadyEmail(
  input: EmailJobInput,
  variables: ProcessSendDataExportReadyEmailVariables,
): EnqueueReturnType {
  const jobId = `data-export-ready__${variables.requestId}`
  return enqueueSendDataExportReadyEmailJob(
    { input, variables },
    {
      jobId,
      deduplication: { id: jobId, mode: 'simple' },
    },
  )
}

export const enqueueSendEmailVerificationToken =
  createEnqueueFunction<ProcessSendEmailVerificationTokenVariables>(
    'processSendEmailVerificationToken',
  )

export const enqueueSendAccountSecurityEmail =
  createEnqueueFunction<ProcessSendAccountSecurityEmailVariables>('processSendAccountSecurityEmail')

export const enqueueSendWelcomeEmail =
  createEnqueueFunction<ProcessSendWelcomeEmailVariables>('processSendWelcomeEmail')

export const enqueueSendCommunityApplicationDecisionEmail =
  createEnqueueFunction<ProcessSendCommunityApplicationDecisionEmailVariables>(
    'processSendCommunityApplicationDecisionEmail',
  )

export const enqueueSendCommunityRoleChangeEmail =
  createEnqueueFunction<ProcessSendCommunityRoleChangeEmailVariables>(
    'processSendCommunityRoleChangeEmail',
  )

export const enqueueSendCommunityOwnershipTransferEmail =
  createEnqueueFunction<ProcessSendCommunityOwnershipTransferEmailVariables>(
    'processSendCommunityOwnershipTransferEmail',
  )

/** One batched add of ownership-transfer emails, one job per successor and community. */
export const enqueueBulkSendCommunityOwnershipTransferEmails = createGlideMqBulkEnqueueFunction({
  queue: emails,
  queueName: QUEUE_NAME,
  jobName: 'processSendCommunityOwnershipTransferEmail',
  sensitive: true,
  buildJob: (job: {
    input: EmailJobInput
    variables: ProcessSendCommunityOwnershipTransferEmailVariables
  }) => ({ data: job }),
})

const enqueueSendCopyrightNoticeEmailJob = createGlideMqEnqueueFunction({
  queue: emails,
  queueName: QUEUE_NAME,
  jobName: 'processSendCopyrightNoticeEmail',
  sensitive: true,
})

/** One batched add of `enqueueSendCopyrightNoticeEmail` jobs, each with its own dedup id. */
export const enqueueBulkSendCopyrightNoticeEmails = createGlideMqBulkEnqueueFunction({
  queue: emails,
  queueName: QUEUE_NAME,
  jobName: 'processSendCopyrightNoticeEmail',
  sensitive: true,
  buildJob: (intentId: string) => ({
    data: { intentId } satisfies ProcessSendCopyrightNoticeEmailVariables,
    opts: copyrightNoticeEmailJobOptions(intentId),
  }),
})

function copyrightNoticeEmailJobOptions(intentId: string): Partial<JobOptions> {
  return {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000, jitter: 0.5 },
    removeOnComplete: 100,
    removeOnFail: 100,
    deduplication: {
      id: `copyright-delivery:${intentId}:email`,
      mode: 'throttle',
      ttl: 5 * 60 * 1000,
    },
  }
}

export function enqueueSendCopyrightNoticeEmail(intentId: string): EnqueueReturnType {
  return enqueueSendCopyrightNoticeEmailJob(
    { intentId } satisfies ProcessSendCopyrightNoticeEmailVariables,
    copyrightNoticeEmailJobOptions(intentId),
  )
}

function createEnqueueFunction<V extends Record<string, unknown>>(
  jobName: EmailJobs,
): (
  input: EmailJobInput,
  variables: V,
) => Promise<Job<{ input: EmailJobInput; variables: V }> | null> {
  const enqueue = createGlideMqEnqueueFunction<{ input: EmailJobInput; variables: V }, EmailJobs>({
    queue: emails,
    queueName: QUEUE_NAME,
    jobName,
    sensitive: true,
  })

  return (input: EmailJobInput, variables: V) => {
    return enqueue({ input, variables })
  }
}

export const enqueueSendReauthenticationToken =
  createEnqueueFunction<ProcessSendReauthenticationTokenVariables>(
    'processSendReauthenticationToken',
  )
