import type { OwnedTransaction } from '@data-stores/psql'
import type { ClassifierRunAdapter, ClassifierRunLease } from './types.mts'

/**
 * Rejects an unexpected agent answer and validates the facts against the pinned configuration.
 */
export function validateRunAgentAnswer<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  configuration: C,
  agentAnswer: A | undefined,
): void {
  if (adapter.validateAgentAnswer) {
    adapter.validateAgentAnswer(configuration, agentAnswer)
    return
  }
  if (agentAnswer !== undefined) throw new Error('classifier run does not accept an agent answer')
}

/** Retains the agent answer in the caller's transaction; a no-op when there is none. */
export async function persistRunAgentAnswer<C, A, E>(
  adapter: ClassifierRunAdapter<C, A, E>,
  query: OwnedTransaction,
  lease: ClassifierRunLease<C>,
  agentAnswer: A | undefined,
): Promise<void> {
  if (agentAnswer === undefined) return
  if (!adapter.persistAgentAnswer) throw new Error('classifier run cannot persist an agent answer')
  await adapter.persistAgentAnswer(query, lease, agentAnswer)
}
