import type { PageResult } from './classifier-sweep-types.mts'
import { runClassifierSweep } from './run-classifier-sweep.mts'
import {
  deleteOldClassifierBatches,
  deleteOldClassifierCalls,
} from './cleanup-classifier-decisions.mts'

/** Clear expired DEFAULT results, then snapshots and parents in FK order. */
export async function cleanupClassifierDecisionRecords(
  cutoffId: string,
  lowerBoundId: string,
  batchSize: number,
  maxBatches: number,
  activeSweeps?: readonly string[],
  topicResultBatchIds?: readonly string[],
): Promise<{
  topicResults: PageResult
  storyResults: PageResult
  communityPromptResults: PageResult
  decisionCandidates: PageResult
  calls: PageResult
  batches: PageResult
}> {
  const limits = { cutoffId, lowerBoundId, batchSize, maxBatches }
  const active = (sweep: string) => activeSweeps === undefined || activeSweeps.includes(sweep)
  const skip = { scanned: 0, deleted: 0, hasMore: false }
  const [topicResults, storyResults, communityPromptResults] = await Promise.all([
    active('topicResults')
      ? runClassifierSweep(limits, {
          kind: 'default',
          sweep: 'topic_results',
          batchIds: topicResultBatchIds,
        })
      : skip,
    active('storyResults')
      ? runClassifierSweep(limits, { kind: 'default', sweep: 'story_results' })
      : skip,
    active('communityPromptResults')
      ? runClassifierSweep(limits, { kind: 'default', sweep: 'community_prompt_results' })
      : skip,
  ])
  const decisionCandidates = active('decisionCandidates')
    ? await runClassifierSweep(limits, { kind: 'default', sweep: 'decision_candidates' })
    : skip
  const calls = active('calls')
    ? await runClassifierSweep(limits, {
        kind: 'records',
        sweep: 'calls',
        deletePage: deleteOldClassifierCalls,
      })
    : skip
  const batches = active('batches')
    ? await runClassifierSweep(limits, {
        kind: 'records',
        sweep: 'batches',
        deletePage: deleteOldClassifierBatches,
      })
    : skip
  return { topicResults, storyResults, communityPromptResults, decisionCandidates, calls, batches }
}
