import { executeAutotaggerAgentRun } from '@agents/autotagger'
import {
  createAutotaggerAgentRunAdapter,
  type AutotaggerAgentEffects,
  type AutotaggerAgentFacts,
  type AutotaggerAgentRunConfiguration,
} from '@services/autotagger'
import type { ClassifierRunRegistration } from './classifier-run-handler.mts'

/** The lease pins the active prompt and model for the entire C7 tool loop. */
export function createAutotaggerAgentRegistration(): ClassifierRunRegistration<
  AutotaggerAgentRunConfiguration,
  AutotaggerAgentFacts,
  AutotaggerAgentEffects
> {
  const adapter = createAutotaggerAgentRunAdapter()
  return {
    adapter,
    execute: (lease, { maxAttempts, signal }) =>
      executeAutotaggerAgentRun({ adapter, lease, maxAttempts, signal }),
  }
}
