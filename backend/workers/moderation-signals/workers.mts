import { backgroundHandler } from '@queues/background/enqueues/define-handler'
import { createBackgroundEnqueue } from '@queues/background/enqueues'
import {
  MODERATION_SIGNALS_BAN_EVASION_JOB,
  MODERATION_SIGNALS_SPAM_DETECTION_JOB,
} from '@queues/background/enqueues/moderation-signals-jobs'
import { detectBanEvasionForMember } from '@services/communities/ban-evasion'
import { processSpamDetection } from './processors.mts'

const enqueueBanHistoryContinuation = createBackgroundEnqueue(MODERATION_SIGNALS_BAN_EVASION_JOB)

export const moderationSignalsHandlers = [
  backgroundHandler(MODERATION_SIGNALS_SPAM_DETECTION_JOB, async job => {
    if (!job.data.versionId) throw new Error('Spam detection job requires versionId in job.data')
    const applied = await processSpamDetection(job.data.versionId)
    return { success: true, applied }
  }),
  backgroundHandler(MODERATION_SIGNALS_BAN_EVASION_JOB, async job => {
    if (!job.data.communityId || !job.data.userId) {
      throw new Error('Ban evasion job requires communityId and userId in job.data')
    }
    const result = await detectBanEvasionForMember(
      job.data.communityId,
      job.data.userId,
      job.data.postId,
      job.data.history?.cursor,
    )
    if ('continuation' in result) {
      const rootJobId = job.data.history?.rootJobId ?? job.id
      const page = (job.data.history?.page ?? 0) + 1
      await enqueueBanHistoryContinuation(
        { ...job.data, history: { rootJobId, page, cursor: result.continuation } },
        { jobId: `ban_evasion_history__${rootJobId}__${page}` },
      )
    }
    return { success: true }
  }),
]
