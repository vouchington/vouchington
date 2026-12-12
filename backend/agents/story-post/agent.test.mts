import { randomUUID } from 'node:crypto'
import { it, expect, describe, beforeAll } from 'vitest'
import { getActiveAgentPrompt } from '@services/classifiers/agent-prompt'
import { OpenAIResponseNotCompletedError } from '@vouchington/ai/openai'
import { findAiUsageRecordForAgent } from '@voucha/test-helpers'
import {
  makeAgentModelCaller,
  makeModelCallResult,
  TEST_OPENAI_SELECTION,
} from '@voucha/test-helpers/agents/model-call-result'
import { callStoryPostAgent, parseStoryPostOutput, type StoryPostModelCaller } from './agent.mts'
import type { Story } from '@services/stories/types'
import type { Response } from 'openai/resources/responses/responses'

const makeStory = (overrides: Partial<Story> = {}): Story =>
  ({
    id: randomUUID(),
    title: 'Test Story Title',
    published_at: new Date('2025-01-01T00:00:00Z'),
    ...overrides,
  }) as Story

const itemSummaries = [
  { title: 'Article One', summary: 'Summary of article one.' },
  { title: 'Article Two', summary: 'Summary of article two.' },
]

describe('callStoryPostAgent', () => {
  let version: Awaited<ReturnType<typeof getActiveAgentPrompt>>
  beforeAll(async () => {
    version = await getActiveAgentPrompt('story-post')
  })

  it('returns the title and summary the model wrote', async () => {
    const result = await callStoryPostAgent(
      makeStory(),
      itemSummaries,
      version,
      makeAgentModelCaller({
        title: 'Concise Headline Here',
        ai_summary_markdown: 'A two sentence summary of the event.',
      }),
    )

    expect(result).toEqual({
      title: 'Concise Headline Here',
      ai_summary_markdown: 'A two sentence summary of the event.',
    })
  })

  it('truncates the title to 100 characters', async () => {
    const result = await callStoryPostAgent(
      makeStory(),
      itemSummaries,
      version,
      makeAgentModelCaller({ title: 'A'.repeat(101), ai_summary_markdown: 'Summary.' }),
    )

    expect(result.title).toBe('A'.repeat(100))
  })

  it.each([
    [
      'the story title when the model title is empty',
      { title: 'Fallback Title' },
      'Fallback Title',
    ],
    ['"Story" when the story has no title either', { title: null }, 'Story'],
  ])('falls back to %s', async (_name, storyOverrides, expected) => {
    const result = await callStoryPostAgent(
      makeStory(storyOverrides),
      itemSummaries,
      version,
      makeAgentModelCaller({ title: '', ai_summary_markdown: 'Summary.' }),
    )

    expect(result.title).toBe(expected)
  })

  it('passes the story id as the safety identifier and the selection to the model caller', async () => {
    const callModel = makeAgentModelCaller({ title: 'Test', ai_summary_markdown: 'Summary.' })
    const story = makeStory()

    await callStoryPostAgent(
      story,
      itemSummaries,
      { ...version, selection: TEST_OPENAI_SELECTION },
      callModel,
    )

    expect(callModel).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('Article One'),
      story.id,
      { selection: TEST_OPENAI_SELECTION },
    )
  })

  it('records the call under the story-post agent with the served model', async () => {
    const responseId = `resp-story-${randomUUID()}`
    const callModel: StoryPostModelCaller = () =>
      Promise.resolve(
        makeModelCallResult(
          { title: 'T', ai_summary_markdown: 'S' },
          { responseId, model: 'claude-haiku-5-5' },
        ),
      )

    await callStoryPostAgent(makeStory(), itemSummaries, version, callModel)

    await expect(
      findAiUsageRecordForAgent('story-post', { inputTokens: 100, outputTokens: 20 }),
    ).resolves.toMatchObject({
      prompt_version_id: version.promptVersionId,
      resolved_model: 'claude-haiku-5-5',
      model_provider: 'anthropic',
      model: 'claude-haiku-5-5',
      pricing_status: 'priced',
    })
  })

  it('records usage from a failed/incomplete response before rethrowing', async () => {
    // Record the billed incomplete response from the thrown error before it propagates.
    const callModel: StoryPostModelCaller = () =>
      Promise.reject(
        new OpenAIResponseNotCompletedError('OpenAI response incomplete: max_output_tokens', {
          status: 'incomplete',
          model: 'gpt-6-luna-2026-10-01',
          service_tier: 'flex',
          usage: { input_tokens: 411, output_tokens: 61 },
          incomplete_details: { reason: 'max_output_tokens' },
        } as Response),
      )

    await expect(
      callStoryPostAgent(
        makeStory(),
        itemSummaries,
        { ...version, selection: TEST_OPENAI_SELECTION },
        callModel,
      ),
    ).rejects.toThrow('OpenAI response incomplete: max_output_tokens')

    await expect(
      findAiUsageRecordForAgent('story-post', { inputTokens: 411, outputTokens: 61 }),
    ).resolves.toMatchObject({
      prompt_version_id: version.promptVersionId,
      resolved_model: TEST_OPENAI_SELECTION.model,
      model_provider: 'openai',
      model: 'gpt-6-luna-2026-10-01',
      service_tier_id: 'flex',
      pricing_status: 'priced',
    })
  })
})

describe('parseStoryPostOutput', () => {
  it('rejects a blank summary', () => {
    expect(() => parseStoryPostOutput({ title: 'Only Title', ai_summary_markdown: '   ' })).toThrow(
      'Invalid story post agent result',
    )
  })

  it('accepts a non-blank summary', () => {
    const output = { title: 'T', ai_summary_markdown: 'S' }
    expect(parseStoryPostOutput(output)).toBe(output)
  })
})
