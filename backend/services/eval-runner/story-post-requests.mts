import {
  renderStoryPostInput,
  renderStoryPostJudgeInput,
  STORY_POST_MAX_OUTPUT_TOKENS,
  STORY_POST_SCHEMA,
  type StoryPostAgentResult,
} from '@agents/story-post'
import { loadJudgePrompt } from '@services/evals/judge-prompt'
import type { EvalJob } from '@services/evals/job-store'
import type { GenerateJsonRequest } from '@vouchington/ai/providers'
import assert from 'http-assert'
import type { EvalSnapshot } from './render.mts'
import {
  parseStoryPostJudgeVote,
  STORY_POST_RUBRIC,
  type StoryPostJudgeVoteOutput,
} from './story-post.mts'
import { parseStoryPostEvalOutput } from './story-post-deterministic.mts'

const STORY_POST_JUDGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['checks'],
  properties: {
    checks: {
      type: 'object',
      additionalProperties: false,
      required: STORY_POST_RUBRIC.map(rule => rule.key),
      properties: Object.fromEntries(
        STORY_POST_RUBRIC.map(rule => [
          rule.key,
          {
            type: 'object',
            additionalProperties: false,
            required: ['pass', 'reason'],
            properties: { pass: { type: 'boolean' }, reason: { type: 'string' } },
          },
        ]),
      ),
    },
  },
} as const

async function renderSnapshotStoryInput(snapshot: EvalSnapshot): Promise<string> {
  if (!snapshot.candidate_snapshot.length) throw new TypeError('Invalid story post case')
  return renderStoryPostInput(
    {
      title: snapshot.input_snapshot.title || null,
      publishedAt: snapshot.input_snapshot.body.trim() || null,
    },
    snapshot.candidate_snapshot.map(candidate => ({
      title: candidate.title,
      summary: candidate.body,
    })),
  )
}

export async function prepareStoryPostRequest(
  prompt: string,
  snapshot: EvalSnapshot,
  safetyIdentifier?: string,
): Promise<GenerateJsonRequest<StoryPostAgentResult>> {
  if (!prompt.trim()) throw new TypeError('Invalid story post case')
  const input = await renderSnapshotStoryInput(snapshot)
  return {
    instructions: prompt,
    input,
    safetyIdentifier,
    schemaName: 'story_post_generation',
    schema: STORY_POST_SCHEMA,
    maxOutputTokens: STORY_POST_MAX_OUTPUT_TOKENS,
    effort: 'low',
    parse: parseStoryPostEvalOutput,
  }
}

export async function prepareStoryPostJudgeRequest(
  judgePrompt: { id: string; prompt: string },
  snapshot: EvalSnapshot,
  generated: StoryPostAgentResult,
  safetyIdentifier?: string,
): Promise<GenerateJsonRequest<StoryPostJudgeVoteOutput>> {
  if (!judgePrompt.prompt.trim()) throw new TypeError('Invalid story post judge prompt')
  const storyInput = await renderSnapshotStoryInput(snapshot)
  const input = await renderStoryPostJudgeInput(storyInput, generated)
  return {
    instructions: judgePrompt.prompt,
    input,
    safetyIdentifier,
    schemaName: 'story_post_rubric_judge',
    schema: STORY_POST_JUDGE_SCHEMA,
    maxOutputTokens: 1_024,
    promptCacheKey: `story-post-judge-${judgePrompt.id}`,
    parse: parseStoryPostJudgeVote,
  }
}

export async function loadActiveJudgePrompt(judge: EvalJob['progress']['judge']) {
  if (!judge) return undefined
  const judgePrompt = await loadJudgePrompt(judge.prompt_version_id)
  assert(
    judgePrompt.provider === judge.provider && judgePrompt.model === judge.model,
    409,
    'Eval judge prompt changed',
  )
  return judgePrompt
}
