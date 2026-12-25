import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { claimCommunityClassifierSlot } from '@services/classifiers/community-slots'
import { addCommunityRevisionCase, addEvalCase } from '@services/evals'
import { getEvalCaseForRun, listEvalCases } from '@services/evals/case-reads'
import { evalConfig } from '@services/evals/config'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { createEvalSet } from '@services/evals/sets'
import { listEvalSets } from '@services/evals/management'
import { createTestMembership } from '@voucha/test-helpers'
import { createClassifierCommunityPromptFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { setTestCommunityAutomodAction } from '@voucha/test-helpers/data-stores/psql/classifier-runs/community-moderation-fixture'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestCommunityMember } from '@voucha/test-helpers/entities/communities'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { recordCommunityAgentPromptChange } from '../community-agent-prompt-audit/index.mts'
import { listCommunityAgentPromptHistory } from '../community-agent-prompts/index.mts'
import { prepareEvalDecision } from './decisions.mts'
import { requestEvalRun } from './index.mts'
import { personalOptions } from './personal.mts'

describe('community rule evals ask the question of the rule action', () => {
  it.each([
    {
      action: 'approve',
      other: 'hold',
      ruleQuestion: 'fits',
      wording: "clearly fit this community rule's description",
    },
    {
      action: 'hold',
      other: 'approve',
      ruleQuestion: 'breaks',
      wording: 'Breaks?',
    },
  ] as const)('leaves a case saved while $action out while the rule is $other', async rule => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    const moderator = await createTestUser()
    const fixture = await createClassifierCommunityPromptFixture()
    await fixture.activateCommunityPromptConfiguration()
    await insertTestCommunityMember({
      communityId: fixture.communityId,
      userId: moderator.id,
      role: 'moderator',
    })
    await createTestMembership({ user_id: moderator.id })
    expect(await claimCommunityClassifierSlot(moderator.id, fixture.communityId)).toBe('ok')
    await setTestCommunityAutomodAction(fixture.communityId, rule.action)
    await recordCommunityAgentPromptChange(
      moderator.id,
      fixture.communityId,
      fixture.communityPromptId,
      'created',
      {},
      { prompt: 'Posts about dogs' },
    )
    const { entries } = await listCommunityAgentPromptHistory(fixture.communityId, {
      promptId: fixture.communityPromptId,
    })
    const evalSetId = await createEvalSet(moderator, {
      classifierId: fixture.communityPromptClassifierId,
      communityId: fixture.communityId,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })
    const postId = await insertTestPost({
      createdById: moderator.id,
      communityId: fixture.communityId,
      slug: `rule-question-${randomUUID()}`,
      title: 'My dog',
      markdown: 'A photo of my dog.',
    })
    const enqueue = vi.fn<(id: string) => Promise<void>>(async () => undefined)
    await addCommunityRevisionCase(
      moderator,
      fixture.communityId,
      fixture.communityPromptClassifierId,
      {
        set_id: evalSetId,
        revision_ids: [entries[0]!.id],
        source: { kind: 'post', id: postId },
        matches: true,
      },
      enqueue,
    )
    const caseId = (await listEvalCases(moderator, evalSetId)).results[0]!.id
    // A directly added case that names the rule is held to the same question.
    await addEvalCase(
      moderator,
      {
        evalSetId,
        source: { kind: 'post', id: postId },
        candidates: [
          { key: 'a', title: '', body: 'Posts about dogs', candidateId: fixture.communityPromptId },
        ],
        expectedLabels: ['a'],
        priority: 'medium',
        required: true,
      },
      enqueue,
    )
    // Only public and custom sources can run on a personal key.
    const customSetId = await createEvalSet(moderator, {
      classifierId: fixture.communityPromptClassifierId,
      communityId: fixture.communityId,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(customSetId)
    })
    await addEvalCase(
      moderator,
      {
        evalSetId: customSetId,
        source: { kind: 'custom', title: 'My dog', body: 'A photo of my dog.' },
        candidates: [
          { key: 'a', title: '', body: 'Posts about dogs', candidateId: fixture.communityPromptId },
        ],
        expectedLabels: ['a'],
        priority: 'medium',
        required: true,
      },
      enqueue,
    )
    const frozen = await getEvalCaseForRun(evalSetId, caseId, 'platform')
    const request = await prepareEvalDecision('Breaks? {{candidate}}', frozen, true)
    expect(request.questions[0]!.question).toContain(rule.wording)

    const run = () =>
      requestEvalRun(
        moderator,
        { evalSetId, promptVersionIds: [fixture.communityPromptVersionId], attempts: 3 },
        enqueue,
      )
    const listed = async () => {
      const { results: cases } = await listEvalCases(moderator, evalSetId)
      const { results: sets } = await listEvalSets(moderator, fixture.communityId, undefined, {
        setId: evalSetId,
      })
      const personal = await personalOptions(moderator, fixture.communityId)
      return {
        offeredForPersonalRun: personal.sets.some(set => set.id === customSetId),
        reasons: cases.map(saved => saved.skip_reason),
        set: sets[0],
      }
    }
    await setTestCommunityAutomodAction(fixture.communityId, rule.other)
    await expect(run()).rejects.toMatchObject({
      status: 400,
      code: 'EVAL_CASES_RULE_ACTION_CHANGED',
      message: "No eligible eval suite: a rule's action changed for every case",
    })
    expect(await listed()).toMatchObject({
      offeredForPersonalRun: false,
      reasons: ['rule_action_changed', 'rule_action_changed'],
      set: { case_count: 0, skipped_case_count: 2, has_cases: false },
    })
    await setTestCommunityAutomodAction(fixture.communityId, rule.action)
    await expect(run()).resolves.toEqual(expect.any(String))
    expect(await listed()).toMatchObject({
      offeredForPersonalRun: true,
      reasons: [null, null],
      set: { case_count: 2, skipped_case_count: 0, has_cases: true },
    })

    // A case that names no rule keeps running, so the others are only left out of the count.
    await addEvalCase(
      moderator,
      {
        evalSetId,
        source: { kind: 'post', id: postId },
        candidates: [{ key: 'a', title: '', body: 'Posts about dogs' }],
        expectedLabels: ['a'],
        priority: 'medium',
        required: true,
      },
      enqueue,
    )
    await setTestCommunityAutomodAction(fixture.communityId, rule.other)
    expect(await listed()).toMatchObject({
      reasons: [null, 'rule_action_changed', 'rule_action_changed'],
      set: { case_count: 1, skipped_case_count: 2, has_cases: true },
    })
    // A refused pilot speaks for its own case; this set still has one that runs.
    await expect(
      requestEvalRun(
        moderator,
        { evalSetId, promptVersionIds: [fixture.communityPromptVersionId], pilotCaseId: caseId },
        enqueue,
      ),
    ).rejects.toMatchObject({
      status: 400,
      code: 'EVAL_CASE_RULE_ACTION_CHANGED',
      message: "No eligible eval suite: the rule's action changed for this case",
    })

    // The suite preview shows the oldest case a run includes, never one it leaves out.
    const previewSetId = await createEvalSet(moderator, {
      classifierId: fixture.communityPromptClassifierId,
      communityId: fixture.communityId,
      graderKind: 'classifier',
    })
    onTestFinished(async () => {
      await removeEvalSet(previewSetId)
    })
    await setTestCommunityAutomodAction(fixture.communityId, rule.action)
    for (const [body, candidateId] of [
      ['Named rule', fixture.communityPromptId],
      ['No rule', undefined],
    ] as const)
      await addEvalCase(
        moderator,
        {
          evalSetId: previewSetId,
          source: { kind: 'custom', title: '', body },
          candidates: [{ key: 'a', title: '', body: 'Posts about dogs', candidateId }],
          expectedLabels: ['a'],
          priority: 'medium',
          required: true,
        },
        enqueue,
      )
    const preview = async () =>
      (await personalOptions(moderator, fixture.communityId)).sets.find(
        set => set.id === previewSetId,
      )?.preview
    expect(await preview()).toBe('Posts about dogs · Named rule')
    await setTestCommunityAutomodAction(fixture.communityId, rule.other)
    expect(await preview()).toBe('Posts about dogs · No rule')
  })
})
