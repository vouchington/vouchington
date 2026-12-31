import type { QueryOptions } from '@data-stores/psql'
import { attachBanEvasionContext } from './ban-evasion-context-attach.mts'
import { applyDeletedTargetLabel } from './deleted-target-label.mts'
import { attachJudgements } from './judgement-attach.mts'
import type { PendingModerationReport } from './pending-moderation-report.mts'
import { attachPostModerationContext } from './post-moderation-context-attach.mts'

export async function enrichModerationReports(
  reports: PendingModerationReport[],
  options?: QueryOptions & { communityId?: string },
): Promise<PendingModerationReport[]> {
  const labelled = reports.map(applyDeletedTargetLabel)
  if (labelled.length === 0) return []
  if (options?.query || options?.client) {
    const withJudgements = await attachJudgements(labelled, options)
    const withContext = await attachPostModerationContext(withJudgements, 'staff', options)
    return attachBanEvasionContext(withContext, options)
  }
  const [withJudgements, withContext, withBanEvasion] = await Promise.all([
    attachJudgements(labelled, options),
    attachPostModerationContext(labelled, 'staff', options),
    attachBanEvasionContext(labelled, options),
  ])
  return labelled.map((_, index) => ({
    ...withBanEvasion[index]!,
    judgement: withJudgements[index]!.judgement,
    post_moderation_context: withContext[index]!.post_moderation_context,
  }))
}
