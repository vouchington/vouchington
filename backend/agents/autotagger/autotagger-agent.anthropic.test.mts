import { describe, expect, it } from 'vitest'
import { generateToolTurn } from '@modules/model-providers/tool-turn'
import { prepareAutotaggerAgentFixture } from '@voucha/test-helpers/autotagger-agent-golden-input'
import { autotaggerGoldenFixtures } from '@voucha/test-helpers/classifier-golden-fixtures'
import {
  callWithDeadlineAndOneRetry,
  SMOKE_CALL_DEADLINE_MS,
} from '@voucha/test-helpers/provider-call-deadline'
import { getActiveAgentPrompt } from '@services/classifiers/agent-prompt'
import { AUTOTAGGER_AGENT_SLUG } from '@voucha/types/entities/autotagger-agent'
import { SEARCH_TOPICS_TOOL, SUBMIT_TOPICS_TOOL } from './agent-tools.mts'

describe('autotagger agent on Anthropic', () => {
  // no-mistakes-timeout-reason: one live Anthropic call under its own deadline, plus one retry
  it('answers one fixture through the production instructions, calling only offered tools', async () => {
    const { prompt, promptVersionId, selection } = await getActiveAgentPrompt(AUTOTAGGER_AGENT_SLUG)
    expect(selection.provider).toBe('anthropic')
    const fixture = autotaggerGoldenFixtures[0]!
    const { input, tools } = await prepareAutotaggerAgentFixture(fixture)

    const turn = await callWithDeadlineAndOneRetry(fixture.id, SMOKE_CALL_DEADLINE_MS, signal =>
      generateToolTurn(
        selection,
        {
          instructions: prompt,
          messages: [{ role: 'user', text: input }],
          tools,
          maxOutputTokens: 8000,
          promptCacheKey: promptVersionId,
          effort: 'medium',
        },
        { signal },
      ),
    )

    // tool_choice: auto lets a completed turn answer in text only; the loop then nudges it.
    for (const call of turn.output.toolCalls) {
      expect([SEARCH_TOPICS_TOOL, SUBMIT_TOPICS_TOOL]).toContain(call.name)
    }
    expect(turn.usage.outputTokens).toBeGreaterThan(0)
  }, 10_000)
})
