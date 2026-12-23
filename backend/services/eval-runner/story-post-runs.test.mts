import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createEvalSet, getEvalCaseForRun, listEvalAttempts, listEvalRuns } from '@services/evals'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { evalConfig } from '@services/evals/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestTopic } from '@voucha/test-helpers/entities/create-test-entities'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { insertTestCommunity, insertTestCommunityMember } from '@voucha/test-helpers'
import { insertTestPostStory } from '@voucha/test-helpers/entities/post-stories'
import { insertTestStory, setTestItemStoryId } from '@voucha/test-helpers/entities/stories'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
} from '@voucha/test-helpers/entities/test-entities'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { makeEvalDue } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import {
  createStoryPostTestClassifier,
  createStoryPostTestJudgePrompt,
  listRecentEvalUsageSlugs,
  removeClassifierPromptVersion,
  removeStoryPostTestClassifier,
} from '@voucha/test-helpers/data-stores/psql/eval-runner-story-post'
import { response } from '@voucha/test-helpers/entities/eval-worker'
import { addEvalCaseWithStoryPost, processEvalJob, requestEvalRun } from './index.mts'
import { STORY_POST_RUBRIC, type StoryPostRubricRuleKey } from './story-post.mts'

const validGeneration = {
  title: 'Grid Upgrade Approved By City Council',
  ai_summary_markdown:
    'City officials approved a major grid upgrade on Tuesday. Crews will begin substation work next spring.',
}

function judgeResponse(overrides: Partial<Record<StoryPostRubricRuleKey, boolean>> = {}) {
  const checks = Object.fromEntries(
    STORY_POST_RUBRIC.map(rule => [
      rule.key,
      { pass: overrides[rule.key] ?? true, reason: `evaluated ${rule.key}` },
    ]),
  )
  return {
    ...response('openai'),
    provider: 'openai' as const,
    model: 'gpt-6-luna',
    output: { checks },
  }
}

type JudgeMock = ReturnType<typeof judgeResponse>

async function createStoryPostSuite() {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const { classifierId, promptVersionId } = await createStoryPostTestClassifier(
    `story-post-test-${randomUUID()}`,
    'anthropic',
  )
  const evalSetId = await createEvalSet(admin, {
    classifierId,
    communityId: null,
    graderKind: 'story_post',
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
    await removeStoryPostTestClassifier(classifierId, promptVersionId)
  })
  const caseId = await addEvalCaseWithStoryPost(admin, {
    evalSetId,
    source: { kind: 'custom', title: 'City Grid Plan', publishedAt: '2026-10-01T12:00:00Z' },
    expectedLabels: [],
    candidates: [
      {
        key: 'article_1',
        title: 'City Approves Grid Plan',
        body: 'Officials approved a grid upgrade.',
      },
    ],
    priority: 'high',
    required: true,
  })
  return { admin, classifierId, promptVersionId, evalSetId, caseId }
}

async function runPilotJob(
  adminId: string,
  evalSetId: string,
  promptVersionId: string,
  caseId: string,
  deps: Parameters<typeof processEvalJob>[1],
) {
  const jobId = await requestEvalRun(await loadTestEvalActor(adminId), {
    evalSetId,
    promptVersionIds: [promptVersionId],
    pilotCaseId: caseId,
  })
  await processEvalJob(jobId, { checkCap: async () => null, ...deps })
  const {
    results: [run],
  } = await listEvalRuns(await loadTestEvalActor(adminId), evalSetId)
  const { results: attempts } = await listEvalAttempts(await loadTestEvalActor(adminId), {
    evalSetId,
    runId: run!.id,
    promptVersionId,
    caseId,
  })
  return { run: run!, attempts }
}

describe('story_post eval cases and pilot judge runs', () => {
  it('validates set scope, labels, and pinned judge version', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const { admin, classifierId, promptVersionId, evalSetId, caseId } = await createStoryPostSuite()
    const { id: communityId } = await insertTestCommunity({ createdById: admin.id })
    await insertTestCommunityMember({ communityId, userId: admin.id, role: 'moderator' })
    await expect(
      createEvalSet(admin, { classifierId, communityId, graderKind: 'story_post' }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      addEvalCaseWithStoryPost(admin, {
        evalSetId,
        source: { kind: 'custom', title: 'X' },
        expectedLabels: ['unexpected'],
        candidates: [{ key: 'article_1', title: 'A', body: 'B' }],
        priority: 'medium',
        required: false,
      }),
    ).rejects.toMatchObject({ status: 400 })
    const unpinnedId = await createStoryPostTestJudgePrompt(null)
    onTestFinished(async () => removeClassifierPromptVersion(unpinnedId))
    for (const extra of [
      { judgePromptVersionId: unpinnedId },
      { judgePromptVersionId: promptVersionId },
      { byoKeyId: randomUUID() },
    ]) {
      await expect(
        requestEvalRun(admin, {
          evalSetId,
          promptVersionIds: [promptVersionId],
          pilotCaseId: caseId,
          ...extra,
        }),
      ).rejects.toMatchObject({ status: 400 })
    }
  })

  it('freezes live story-post and story source articles independently of later mutations', async () => {
    const { admin, evalSetId } = await createStoryPostSuite()
    const topic = await createTestTopic({ user: admin, name: `Story Topic ${randomUUID()}` })
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const item1 = await createTestRssFeedItemWithUrl(feedId)
    const item2 = await createTestRssFeedItemWithUrl(feedId)
    const story = await insertTestStory({ title: 'Original Frozen Story' })
    await setTestItemStoryId(item1.id, story.id)
    const postId = await insertTestPost({
      title: 'Story Post',
      slug: `story-post-${randomUUID()}`,
      createdById: admin.id,
      markdown: '',
      postType: 'story',
    })
    await insertTestPostStory(postId, story.id, admin.id)
    const postCaseId = await addEvalCaseWithStoryPost(admin, {
      evalSetId,
      source: { kind: 'post', id: postId },
      expectedLabels: [],
      priority: 'medium',
      required: false,
    })
    const storyCaseId = await addEvalCaseWithStoryPost(admin, {
      evalSetId,
      source: { kind: 'story', id: story.id },
      expectedLabels: [],
      priority: 'medium',
      required: false,
    })
    await setTestItemStoryId(item2.id, story.id)
    expect(
      (await getEvalCaseForRun(evalSetId, postCaseId, 'platform')).candidate_snapshot,
    ).toMatchObject([{ title: item1.title }])
    expect(
      (await getEvalCaseForRun(evalSetId, storyCaseId, 'platform')).candidate_snapshot,
    ).toMatchObject([{ title: item1.title }])
  })

  it('stops early at 2 agreeing judge votes and records judge version and separate cost', async () => {
    const { admin, promptVersionId, evalSetId, caseId } = await createStoryPostSuite()
    const judge = vi.fn<() => Promise<JudgeMock>>(async () => judgeResponse())
    const { run, attempts } = await runPilotJob(admin.id, evalSetId, promptVersionId, caseId, {
      pilot: async () => ({ ...response('anthropic'), output: validGeneration }),
      judge,
    })
    expect(judge).toHaveBeenCalledTimes(2)
    expect(run).toMatchObject({
      status: 'completed',
      judge_provider: 'openai',
      judge_model: 'gpt-6-luna',
    })
    expect(run.judge_prompt_version_id).toEqual(expect.any(String))
    expect(Number(run.agent_cost_microunits)).toBeGreaterThan(0)
    expect(Number(run.judge_cost_microunits)).toBeGreaterThan(0)
    expect(attempts).toMatchObject([
      {
        passed: true,
        grader_detail: {
          kind: 'story_post',
          judge: { passes: 2, failures: 0, total_votes: 2, stopped_early: true },
        },
      },
    ])
    const slugs = await listRecentEvalUsageSlugs()
    expect(slugs).toContain('eval')
    expect(slugs).toContain('eval-judge')
  })

  it('runs a 3rd tiebreak vote and grades failed critical rules as failed', async () => {
    const { admin, promptVersionId, evalSetId, caseId } = await createStoryPostSuite()
    const judge = vi
      .fn<() => Promise<JudgeMock>>()
      .mockResolvedValueOnce(judgeResponse())
      .mockResolvedValueOnce(judgeResponse({ grounded_in_sources: false }))
      .mockResolvedValueOnce(judgeResponse({ neutral_tone: false }))
    const { attempts } = await runPilotJob(admin.id, evalSetId, promptVersionId, caseId, {
      pilot: async () => ({ ...response('anthropic'), output: validGeneration }),
      judge,
    })
    expect(judge).toHaveBeenCalledTimes(3)
    expect(attempts[0]).toMatchObject({
      passed: false,
      grader_detail: { judge: { passes: 1, failures: 2, total_votes: 3, stopped_early: false } },
    })
  })

  it('skips the judge completely when deterministic checks fail', async () => {
    const { admin, promptVersionId, evalSetId, caseId } = await createStoryPostSuite()
    const judge = vi.fn<() => Promise<JudgeMock>>(async () => judgeResponse())
    const {
      run,
      attempts: [attempt],
    } = await runPilotJob(admin.id, evalSetId, promptVersionId, caseId, {
      pilot: async () => ({
        ...response('anthropic'),
        output: {
          title: 'X'.repeat(120),
          ai_summary_markdown: validGeneration.ai_summary_markdown,
        },
      }),
      judge,
    })
    expect(judge).not.toHaveBeenCalled()
    expect(run.judge_cost_microunits).toBe('0')
    expect(Number(run.agent_cost_microunits)).toBeGreaterThan(0)
    expect(attempt).toMatchObject({
      passed: false,
      grader_detail: {
        kind: 'story_post',
        deterministic: { checks: { title_length: { pass: false } } },
        judge: null,
      },
    })
  })

  it('advances without duplicate generation when reclaim follows final judge checkpoint', async () => {
    const { admin, promptVersionId, evalSetId, caseId } = await createStoryPostSuite()
    const jobId = await requestEvalRun(admin, {
      evalSetId,
      promptVersionIds: [promptVersionId],
      pilotCaseId: caseId,
    })
    const pilot = vi.fn<NonNullable<NonNullable<Parameters<typeof processEvalJob>[1]>['pilot']>>(
      async () => ({ ...response('anthropic'), output: validGeneration }),
    )
    const judge = vi.fn<() => Promise<JudgeMock>>(async () => judgeResponse())
    let judgeUsageCalls = 0
    await expect(
      processEvalJob(jobId, {
        checkCap: async () => null,
        pilot,
        judge,
        recordUsage: async entry => {
          if (entry.agentSlug === 'eval-judge' && ++judgeUsageCalls === 2)
            throw new Error('ledger error')
        },
      }),
    ).rejects.toThrow('ledger error')
    expect(pilot).toHaveBeenCalledTimes(1)
    await makeEvalDue(jobId)
    await processEvalJob(jobId, {
      checkCap: async () => null,
      pilot,
      judge,
      recordUsage: async () => {},
    })
    expect(pilot).toHaveBeenCalledTimes(1)
    expect((await listEvalRuns(admin, evalSetId)).results[0]!.status).toBe('completed')
  })
})
