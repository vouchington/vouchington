import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { comparison } from '../../test-helpers/entities/eval-comparison.mts'
import { softDeleteTestUserAndWaitBeforeCommit } from '@voucha/test-helpers/entities/users-lifecycle'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { getEvalCaseForRun, listEvalCases } from './case-reads.mts'
import { randomUUID } from 'node:crypto'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { insertTestPost } from '../../test-helpers/entities/posts.mts'
import { deletePost } from '../posts/delete.mts'
import { getPostByAny } from '../posts/get.mts'
import { addEvalCase } from './cases.mts'
import { createEvalSet } from './sets.mts'
import { listEvalRuns } from './history.mts'
import { listEvalAttempts, recordEvalRun } from './runs.mts'
import {
  evalActorWrites,
  retainedEvalAttempts,
} from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { createClassifierCommunityPromptFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { createTestMembership } from '@voucha/test-helpers'
import { moderatorEvalsConfig } from './moderator-evals-config.mts'
import { claimCommunityClassifierSlot } from '../classifiers/community-slots.mts'
import {
  insertTestCommunity,
  insertTestCommunityMember,
  removeTestCommunityMember,
} from '../../test-helpers/entities/communities.mts'

describe('eval access and deletion', () => {
  it.each(['member', 'removed moderator', 'other community moderator'])(
    'hides community cases and rejects additions for a %s',
    async role => {
      const { communityId, communityPromptClassifierId, activateCommunityPromptConfiguration } =
        await createClassifierCommunityPromptFixture()
      onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
      const moderator = await createTestUser()
      await insertTestCommunityMember({ communityId, userId: moderator.id, role: 'moderator' })
      const actor = await createTestUser()
      const target =
        role === 'other community moderator'
          ? (await insertTestCommunity({ createdById: moderator.id })).id
          : communityId
      await insertTestCommunityMember({
        communityId: target,
        userId: actor.id,
        role: role === 'member' ? 'member' : 'moderator',
      })
      if (role === 'removed moderator') await removeTestCommunityMember(communityId, actor.id)
      const evalSetId = await createEvalSet(moderator, {
        communityId,
        classifierId: communityPromptClassifierId,
        graderKind: 'classifier',
      })
      await createTestMembership({ user_id: moderator.id })
      expect(await claimCommunityClassifierSlot(moderator.id, communityId)).toBe('ok')
      await activateCommunityPromptConfiguration()
      const input = {
        evalSetId,
        expectedLabels: ['topic'],
        priority: 'high' as const,
        required: true,
        source: { kind: 'custom' as const, title: 'Example', body: 'Topic text' },
        candidates: [{ key: 'topic', title: 'Topic', body: 'Is this on topic?' }],
      }
      const id = await addEvalCase(moderator, input)
      await expect(listEvalCases(actor, evalSetId)).rejects.toMatchObject({ status: 404 })
      await expect(addEvalCase(actor, input)).rejects.toMatchObject({ status: 404 })
      expect((await listEvalCases(moderator, evalSetId)).results).toMatchObject([{ id }])
    },
  )

  it.each(['createEvalSet', 'addEvalCase', 'recordEvalRun.lockActiveUser'])(
    'rejects %s when account deletion commits during the write',
    async queryMarker => {
      const { classifierId, evalSetId, id, run, attempt, caseId } = await comparison()
      const actor = await createTestUser({ administrator: true })
      const release = Promise.withResolvers<void>()
      const ready = Promise.withResolvers<void>()
      let holderProcessId = 0
      const deleting = softDeleteTestUserAndWaitBeforeCommit(
        actor.id,
        release.promise,
        ready.resolve,
        async query => {
          holderProcessId = await getTestPostgresBackendProcessId(query)
        },
      )
      try {
        await Promise.race([ready.promise, deleting])
        await expect(
          withTestOwnedPostgresWait(
            {
              holderProcessId,
              pool: 'write',
              lock: { kind: 'transaction' },
              queryMarker,
              releaseHolder: async () => {
                release.resolve()
                await deleting
              },
            },
            async waitForLock => {
              const writing =
                queryMarker === 'createEvalSet'
                  ? createEvalSet(actor, {
                      classifierId,
                      communityId: null,
                      graderKind: 'classifier',
                    })
                  : queryMarker === 'addEvalCase'
                    ? addEvalCase(actor, {
                        evalSetId,
                        source: { kind: 'custom', title: 'New', body: 'Text' },
                        expectedLabels: ['yes'],
                        priority: 'high',
                        required: true,
                      })
                    : recordEvalRun(actor, run, [attempt])
              await waitForLock(writing)
              release.resolve()
              return writing
            },
          ),
        ).rejects.toMatchObject({ code: '23514' })
      } finally {
        release.resolve()
        await deleting
      }
      expect(await evalActorWrites(actor.id)).toEqual({
        created: false,
        added: false,
        requested: false,
      })
      expect((await listEvalCases(await loadTestEvalActor(id), evalSetId)).results).toMatchObject([
        { id: caseId },
      ])
      expect((await listEvalRuns(await loadTestEvalActor(id), evalSetId)).results).toEqual([])
      expect(await retainedEvalAttempts(caseId)).toBe(0)
    },
  )

  it('keeps a surviving comment visible in case and attempt exports and replay after root deletion', async () => {
    const { admin, id, sourceId, evalSetId, promptVersionId, run, attempt } =
      await comparison('post')
    const comment = await insertTestPost({
      createdById: id,
      title: 'Comment',
      markdown: 'Surviving text',
      slug: randomUUID(),
      postType: 'comment',
      rootId: sourceId,
      parentId: sourceId,
    })
    const candidates = [{ key: 'yes', title: 'Evidence', body: 'Surviving text' }]
    const caseId = await addEvalCase(await loadTestEvalActor(id), {
      evalSetId,
      source: { kind: 'post', id: comment },
      expectedLabels: ['yes'],
      priority: 'critical',
      required: true,
      candidates,
    })
    const text = {
      raw_output: { quote: 'Surviving text' },
      grader_detail: { evidence: 'Surviving text' },
    }
    const runId = await recordEvalRun(
      await loadTestEvalActor(id),
      { ...run, byo_key_id: null, planned_cases: [{ ...run.planned_cases[0]!, id: caseId }] },
      [{ ...attempt, eval_case_id: caseId, ...text }],
    )
    await deletePost(admin, (await getPostByAny(sourceId))!)
    const copy = { input_snapshot: { body: 'Surviving text' }, candidate_snapshot: candidates }
    expect((await listEvalCases(await loadTestEvalActor(id), evalSetId)).results).toMatchObject([
      { id: caseId, source_deleted_at: null, ...copy },
      { input_snapshot: { body: '[source deleted]' } },
    ])
    expect(await getEvalCaseForRun(evalSetId, caseId, 'platform')).toMatchObject(copy)
    expect(
      (
        await listEvalAttempts(await loadTestEvalActor(id), {
          evalSetId,
          caseId,
          promptVersionId,
          runId,
        })
      ).results,
    ).toMatchObject([text])
  })
})
