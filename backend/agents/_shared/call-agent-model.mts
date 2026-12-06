import type { ModelSelection } from '@modules/model-providers/types'
import type { ModelCallResult } from '@vouchington/ai/providers'
import {
  callRecordingModelUsage,
  type CallRecordingModelUsageParams,
} from './call-recording-model-usage.mts'

/** What an agent's model caller receives besides its prompt. */
export type AgentModelCall = {
  selection: ModelSelection
  /** The caller's deadline; a provider request in flight is cancelled when it aborts. */
  signal?: AbortSignal
}

/** The seam every migrated agent exposes so tests can replace the real provider call. */
export type AgentModelCaller<Output> = (
  input: string,
  safetyIdentifier: string,
  call: AgentModelCall,
) => Promise<ModelCallResult<Output>>

/**
 * Calls an agent's model on the provider its caller selected and settles the usage ledger for the
 * result, or for a billed answer that failed validation. The agent entry point passes the
 * `{ provider, model }` its service setting holds; the agent has no hidden default.
 */
export function callAgentModel<Output>(
  params: CallRecordingModelUsageParams & {
    input: string
    safetyIdentifier: string
    callModel: AgentModelCaller<Output>
  },
): Promise<ModelCallResult<Output>> {
  const { input, safetyIdentifier, callModel, ...recording } = params
  return callRecordingModelUsage(
    () => callModel(input, safetyIdentifier, { selection: params.selection }),
    recording,
  )
}
