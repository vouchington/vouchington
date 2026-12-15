import type {
  AgentTurnMessage,
  ToolCall,
  ToolDefinition,
  ToolResultBlock,
  ToolTurnRequest,
  ToolTurnResult,
} from '@vouchington/ai/providers'
import {
  parseSubmission,
  runSearchTopicsTool,
  SEARCH_TOPICS_TOOL,
  SUBMIT_TOPICS_TOOL,
  type SearchTopics,
} from './agent-tools.mts'

export type AutotaggerAgentBounds = {
  maxTurns: number
  maxToolCalls: number
  maxOutputTokens: number
}

/** Why the loop ended. Only `submitted` carries an answer; every other reason answers with none. */
type AutotaggerAgentEnd = 'submitted' | 'turns-exhausted' | 'output-budget-exhausted' | 'stalled'

export type AutotaggerAgentLoopResult = {
  topicIds: readonly string[]
  end: AutotaggerAgentEnd
  turns: number
  toolCalls: number
}

export type AutotaggerAgentLoopInput = {
  prompt: string
  promptVersionId: string
  input: string
  tools: readonly ToolDefinition[]
  candidateIds: readonly string[]
  bounds: AutotaggerAgentBounds
  search: SearchTopics
  /** One billed model turn; the executor wires spend cap, attempt reservation and the ledger. */
  callTurn: (request: ToolTurnRequest, turn: number) => Promise<ToolTurnResult>
  onInvalidSubmission?: () => void
  safetyIdentifier?: string
  /** The run's deadline, checked before every turn so a slow run stops billing at its lease. */
  signal?: AbortSignal
}

/** The least output a turn may be given: room to think, then call a tool. */
const MIN_TURN_OUTPUT_TOKENS = 1_000

/** Sent after a turn that answered in text with no tool call. */
const NO_TOOL_CALL_NUDGE = `You did not call a tool. Call ${SUBMIT_TOPICS_TOOL} now with the candidate ids that apply, or with an empty list if none do.`

function callsSignature(calls: readonly ToolCall[]): string {
  return JSON.stringify(calls.map(call => ({ name: call.name, input: call.input })))
}

/**
 * The bounded tool-use loop of the reasoning autotagger. Each turn the model may think, then calls
 * a tool: `lookup_candidate_topics` to look a topic up, or `submit_topics` to answer with candidate
 * ids. A turn with no tool call is answered with a message telling the model to submit. The loop
 * ends on the first valid submission, and answers with no topics when it runs out of turns or
 * output tokens, or repeats itself (two turns in a row with no tool call included): a bound is a
 * stop, never a reason to guess. Tool calls past the bound get an error result that tells the
 * model to submit. Every id the loop returns was checked against the closed candidate set. Each
 * assistant turn is replayed with its provider items, so thinking survives between turns.
 */
export async function runAutotaggerAgentLoop(
  params: AutotaggerAgentLoopInput,
): Promise<AutotaggerAgentLoopResult> {
  const { bounds } = params
  const candidates = new Set(params.candidateIds)
  let messages: AgentTurnMessage[] = [{ role: 'user', text: params.input }]
  let outputTokens = 0
  let toolCallCount = 0
  let previousSignature: string | undefined
  const result = (end: AutotaggerAgentEnd, turns: number, topicIds: readonly string[] = []) => ({
    topicIds,
    end,
    turns,
    toolCalls: toolCallCount,
  })

  for (let turn = 1; turn <= bounds.maxTurns; turn++) {
    params.signal?.throwIfAborted()
    const remaining = bounds.maxOutputTokens - outputTokens
    // Below the floor a turn would spend its tokens thinking and stop at max_tokens, a billed
    // failure; ending here answers with no topics instead.
    if (remaining < MIN_TURN_OUTPUT_TOKENS) return result('output-budget-exhausted', turn - 1)
    // oxlint-disable-next-line no-await-in-loop -- each model turn depends on the previous turn messages and tool results
    const response = await params.callTurn(
      {
        instructions: params.prompt,
        messages,
        tools: params.tools,
        maxOutputTokens: remaining,
        safetyIdentifier: params.safetyIdentifier,
        promptCacheKey: params.promptVersionId,
        effort: 'medium',
      },
      turn,
    )
    outputTokens += response.usage.outputTokens
    // The whole output, `providerItems` included, so the next turn replays the model's
    // thinking blocks unchanged.
    messages = messages.concat({ role: 'assistant', ...response.output })
    const { toolCalls } = response.output
    const signature = callsSignature(toolCalls)
    if (signature === previousSignature) return result('stalled', turn)
    previousSignature = signature
    if (toolCalls.length === 0) {
      messages = messages.concat({ role: 'user', text: NO_TOOL_CALL_NUDGE })
      continue
    }

    const results: ToolResultBlock[] = []
    for (const call of toolCalls) {
      if (call.name === SUBMIT_TOPICS_TOOL) {
        const submission = parseSubmission(call.input, candidates)
        if (submission.ok) return result('submitted', turn, submission.topicIds)
        params.onInvalidSubmission?.()
        results.push({ callId: call.id, content: submission.error, isError: true })
        continue
      }
      if (call.name !== SEARCH_TOPICS_TOOL) {
        results.push({ callId: call.id, content: `Unknown tool ${call.name}.`, isError: true })
        continue
      }
      if (toolCallCount >= bounds.maxToolCalls) {
        results.push({
          callId: call.id,
          content: 'Tool call limit reached. Call submit_topics now.',
          isError: true,
        })
        continue
      }
      toolCallCount++
      // oxlint-disable-next-line no-await-in-loop -- tool calls run in order against a shared tool-call budget and stop on the first valid submission
      const output = await runSearchTopicsTool(call.input, candidates, params.search)
      results.push({ callId: call.id, content: output.content, isError: output.isError })
    }
    messages = messages.concat({ role: 'tool', results })
  }
  return result('turns-exhausted', bounds.maxTurns)
}
