import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { claimCommunityClassifierSlot } from '@services/classifiers/community-slots'
import { addCommunityRevisionCase, addEvalCase } from '@services/evals'
import { getEvalCaseForRun, listEvalCases } from '@services/evals/case-reads'
import { evalConfig } from '@services/evals/config'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { createEvalSet } from '@services/evals/sets'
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
    const frozen = await getEvalCaseForRun(evalSetId, caseId, 'platform')
    const request = await prepareEvalDecision('Breaks? {{candidate}}', frozen, true)
    expect(request.questions[0]!.question).toContain(rule.wording)

    const run = () =>
      requestEvalRun(
        moderator,
        { evalSetId, promptVersionIds: [fixture.communityPromptVersionId], attempts: 3 },
        enqueue,
      )
    await setTestCommunityAutomodAction(fixture.communityId, rule.other)
    await expect(run()).rejects.toMatchObject({ status: 400, message: 'No eligible eval suite' })
    await setTestCommunityAutomodAction(fixture.communityId, rule.action)
    await expect(run()).resolves.toEqual(expect.any(String))
  })
})
