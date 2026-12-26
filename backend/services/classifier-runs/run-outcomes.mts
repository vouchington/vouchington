import { beginTransaction } from '@data-stores/psql'
import { retryPostgresDeadlock } from '@data-stores/psql/retry-deadlock'
import { persistClassifierDecision } from '@services/classifiers/persist-classifier-decision'
import type { PersistClassifierDecisionInput } from '@services/classifiers/types'
import sql from 'sql-template-strings'
import { lockHeldClassifierRun } from './run-lock.mts'
import { persistRunAgentAnswer, validateRunAgentAnswer } from './run-agent-answer.mts'
import {
  assertPersistedDecisionMatchesRun,
  readInactiveRunTopicIds,
  assertRemoteInputCandidates,
  assertRemoteInputIdentity,
  hasNoCapturedCandidates,
} from './run-remote-checks.mts'
import type { ClassifierRunAdapter, ClassifierRunLease } from './types.mts'

export type PersistClassifierRunOutcomesInput<C, A> = {
  lease: ClassifierRunLease<C>
  agentAnswer?: A
  remoteDecision?: PersistClassifierDecisionInput
}

/**
 * Makes the complete configured outcomes durable under the lease: the C3 decision or agent
 * answer and the phase marker share one transaction, so effects only ever see a complete result.
 */
export function persistClassifierRunOutcomes<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  input: PersistClassifierRunOutcomesInput<C, A>,
): Promise<'persisted' | 'replay' | 'stale'> {
  return retryPostgresDeadlock(() => persistClassifierRunOutcomesOnce(adapter, input))
}

async function persistClassifierRunOutcomesOnce<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  input: PersistClassifierRunOutcomesInput<C, A>,
): Promise<'persisted' | 'replay' | 'stale'> {
  const { lease } = input
  await using query = await beginTransaction()
  const locked = await lockHeldClassifierRun(adapter, query, lease)
  if (!locked) return 'stale'
  if (locked.row.outcomes_persisted_at) return 'replay'
  validateRunAgentAnswer(adapter, lease.resolved.configuration, input.agentAnswer)
  if (lease.decisionBatchId === null) {
    if (input.remoteDecision) {
      throw new Error('Local-only classifier run cannot persist remote output')
    }
  } else if (!input.remoteDecision) {
    // Only a run with no captured candidates left may persist without a decision: it asked nothing.
    if (!hasNoCapturedCandidates(lease)) {
      throw new Error('Remote classifier run requires a complete remote output')
    }
  } else {
    assertRemoteInputIdentity(lease, input.remoteDecision)
    assertRemoteInputCandidates(lease, input.remoteDecision)
    const persisted = await persistClassifierDecision(input.remoteDecision, {
      query,
      activeRunId: lease.runId,
    })
    assertPersistedDecisionMatchesRun(
      lease,
      persisted.decision,
      await readInactiveRunTopicIds(query, lease),
    )
  }
  await persistRunAgentAnswer(adapter, query, lease, input.agentAnswer)
  await query(sql`/* persistClassifierRunOutcomes */
    UPDATE classifier_runs SET outcomes_persisted_at = clock_timestamp() WHERE id = ${lease.runId}
  `)
  await query.commit()
  return 'persisted'
}
