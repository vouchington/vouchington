import { randomUUID } from 'node:crypto'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { claimCommunityClassifierSlot } from '@services/classifiers/community-slots'
import {
  addCommunityRevisionCase,
  addEvalCase,
  listEvalRuns,
  loadRunThresholdChart,
} from '@services/evals'
import { listEvalCases } from '@services/evals/case-reads'
import { createEvalSet } from '@services/evals/sets'
import { evalConfig } from '@services/evals/config'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { createTestMembership } from '@voucha/test-helpers'
import { createClassifierCommunityPromptFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { recordCommunityAgentPromptChange } from '../community-agent-prompt-audit/index.mts'
import { listCommunityAgentPromptHistory } from '../community-agent-prompts/index.mts'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers/entities/communities'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { runEvalDecision } from './decisions.mts'
import { requestEvalRun, processEvalJob } from './index.mts'

describe('shared global and per-community classifier evals', () => {
  it('shares one code path while isolating scope and permissions', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        global_enabled: true,
      }),
    )
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))

    const admin = await createTestUser({ administrator: true })
    const moderator = await createTestUser()
    const outsider = await createTestUser()
    const fixture = await createClassifierCommunityPromptFixture()
    await fixture.activateCommunityPromptConfiguration()

    await insertTestCommunityMember({
      communityId: fixture.communityId,
      userId: moderator.id,
      role: 'moderator',
    })
    await createTestMembership({ user_id: moderator.id })
    expect(await claimCommunityClassifierSlot(moderator.id, fixture.communityId)).toBe('ok')

    const otherCommunity = await insertTestCommunity({
      createdById: outsider.id,
      visibility: 'private',
    })
    const foreignPostId = await insertTestPost({
      createdById: outsider.id,
      communityId: otherCommunity.id,
      slug: `foreign-${randomUUID()}`,
      title: 'Private other',
      markdown: 'Private body',
    })

    const globalSetId = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    const scope = {
      classifierId: fixture.communityPromptClassifierId,
      communityId: fixture.communityId,
      graderKind: 'classifier' as const,
    }
    await expect(createEvalSet(admin.id, scope)).rejects.toMatchObject({ status: 403 })
    await expect(
      createEvalSet(moderator.id, { ...scope, classifierId: fixture.classifierId }),
    ).rejects.toMatchObject({ status: 404 })
    const communitySetId = await createEvalSet(moderator.id, scope)
    onTestFinished(async () => {
      await removeEvalSet(globalSetId)
      await removeEvalSet(communitySetId)
    })
    const grading = {
      evalSetId: communitySetId,
      priority: 'medium' as const,
      required: true,
      expectedLabels: [],
    }
    await expect(
      addEvalCase(moderator.id, { ...grading, source: { kind: 'rss', id: fixture.rssFeedItemId } }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      addEvalCase(moderator.id, { ...grading, source: { kind: 'post', id: foreignPostId } }),
    ).rejects.toMatchObject({ status: 409 })
    await recordCommunityAgentPromptChange(
      moderator.id,
      fixture.communityId,
      fixture.communityPromptId,
      'created',
      {},
      { prompt: 'Mentions a dog?' },
    )
    await recordCommunityAgentPromptChange(
      moderator.id,
      fixture.communityId,
      fixture.communityPromptId,
      'updated',
      { prompt: 'Mentions a dog?' },
      { prompt: 'Mentions a pet?' },
    )
    const { entries } = await listCommunityAgentPromptHistory(fixture.communityId, {
      promptId: fixture.communityPromptId,
    })
    const ids = entries.map(entry => entry.id)
    expect(ids).toHaveLength(2)
    const ownPostId = await insertTestPost({
      createdById: moderator.id,
      communityId: fixture.communityId,
      slug: `own-${randomUUID()}`,
      title: 'Community post',
      markdown: 'Community content.',
    })
    const enqueue = vi.fn<(id: string) => Promise<void>>(async () => undefined)
    for (const delta of [{ enabled: true }, { prompt: 42 }, { prompt: '  ' }]) {
      await recordCommunityAgentPromptChange(
        moderator.id,
        fixture.communityId,
        fixture.communityPromptId,
        'updated',
        {},
        delta,
      )
      const {
        entries: [invalid],
      } = await listCommunityAgentPromptHistory(fixture.communityId, {
        promptId: fixture.communityPromptId,
      })
      await expect(
        addCommunityRevisionCase(
          moderator.id,
          fixture.communityId,
          scope.classifierId,
          {
            set_id: communitySetId,
            revision_ids: [ids[0]!, invalid!.id],
            source: { kind: 'post', id: ownPostId },
            matches: true,
          },
          enqueue,
        ),
      ).rejects.toMatchObject({ status: 409 })
    }
    expect(enqueue).not.toHaveBeenCalled()
    await addCommunityRevisionCase(
      moderator.id,
      fixture.communityId,
      scope.classifierId,
      {
        set_id: communitySetId,
        revision_ids: ids,
        source: { kind: 'post', id: ownPostId },
        matches: true,
      },
      enqueue,
    )
    const cases = await listEvalCases(moderator.id, communitySetId)
    expect(cases.results).toMatchObject([
      {
        candidate_snapshot: [
          { key: ids[0], candidateId: fixture.communityPromptId, body: 'Mentions a pet?' },
          { key: ids[1], candidateId: fixture.communityPromptId, body: 'Mentions a dog?' },
        ],
      },
    ])
    const fetch = vi.fn<StructuredDecisionFetch>(async () =>
      makeStructuredDecisionResponse(
        makeOpenAIStructuredDecisionBody({
          answers: ids.map((name, i) => ({
            name,
            type: 'predicate' as const,
            probability: i === 0 ? 0.91 : 0.1,
          })),
        }),
      ),
    )
    const pilotJobId = enqueue.mock.calls[0]![0]
    await processEvalJob(pilotJobId!, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })
    const communityRun = (await listEvalRuns(moderator.id, communitySetId)).results[0]!

    const chart = await loadRunThresholdChart(moderator.id, {
      evalSetId: communitySetId,
      runId: communityRun.id,
      promptVersionId: fixture.communityPromptVersionId,
      candidateKey: ids[0]!,
    })
    expect(chart.effectiveBounds?.default).toEqual({ lower: 0.25, upper: 0.75 })
    expect(chart.upper).toMatchObject([{ threshold: 0.9099 }])
    const otherChart = await loadRunThresholdChart(moderator.id, {
      evalSetId: communitySetId,
      runId: communityRun.id,
      promptVersionId: fixture.communityPromptVersionId,
      candidateKey: ids[1]!,
    })
    expect(otherChart.upper).toMatchObject([{ threshold: 0.0999 }])
    const full = await requestEvalRun(
      moderator.id,
      {
        evalSetId: communitySetId,
        promptVersionIds: [fixture.communityPromptVersionId],
        attempts: 3,
      },
      enqueue,
    )
    await processEvalJob(full, {
      checkCap: async () => null,
      decide: (model, req) => runEvalDecision(model, req, { apiKey: 'test-key', fetch }),
    })
    expect(fetch).toHaveBeenCalledTimes(4)
    expect((await listEvalRuns(moderator.id, communitySetId)).results[0]).toMatchObject({
      status: 'completed',
      is_complete_suite: true,
    })

    // Set-scoped calls deny unauthorized viewers with 404 so callers cannot probe whether a set exists.
    await expect(
      loadRunThresholdChart(outsider.id, {
        evalSetId: communitySetId,
        runId: communityRun.id,
        promptVersionId: fixture.communityPromptVersionId,
      }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      addEvalCase(moderator.id, {
        evalSetId: globalSetId,
        source: { kind: 'custom', title: 'Global', body: 'Blocked' },
        priority: 'low',
        required: false,
        expectedLabels: [],
      }),
    ).rejects.toMatchObject({ status: 404 })
  })
})
