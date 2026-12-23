import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { expireEvalCases, repairEvalCaseSources } from '@services/evals/deletion'
import { addEvalCase, createEvalSet, getEvalCaseForRun } from '@services/evals'
import { listEvalCases } from '@services/evals/case-reads'
import { evalConfig } from '@services/evals/config'
import { createTestTopic } from '../../test-helpers/entities/create-test-entities.mts'
import { createClassifierFixtureData } from '../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import {
  ageDeletedEvalCase,
  positionEvalRepairAbove,
  readStoredEvalCase,
  withEvalCaseTransaction,
} from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { removeEvalSet } from '../../test-helpers/data-stores/psql/eval-runs.mts'
import { insertTestPostStory } from '../../test-helpers/entities/post-stories.mts'
import { insertTestPost } from '../../test-helpers/entities/posts.mts'
import { deleteTestStory, setTestItemStoryId } from '../../test-helpers/entities/stories.mts'
import { setTestStoryMemberSourceState } from '../../test-helpers/entities/story-member-pages.mts'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
} from '../../test-helpers/entities/test-entities.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { addEvalCaseWithStoryPost, captureStoryPost } from './story-post-cases.mts'

async function suite() {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const fixture = await createClassifierFixtureData()
  const evalSetId = await createEvalSet(admin, {
    classifierId: fixture.classifierId,
    communityId: null,
    graderKind: 'story_post',
  })
  onTestFinished(async () => {
    await removeEvalSet(evalSetId)
  })
  const capture = (source: { kind: 'post' | 'story'; id: string }) =>
    addEvalCaseWithStoryPost(admin, {
      evalSetId,
      source,
      expectedLabels: [],
      priority: 'high',
      required: true,
    })
  return { admin, evalSetId, capture, ...fixture }
}

const readSource = async (caseId: string) =>
  (await readStoredEvalCase(caseId))?.fixture as {
    source_story_id: string | null
    source_post_id: string | null
    source_visibility: string
    source_deleted_at: string | null
  }

const redacted = {
  input_snapshot: { title: '[source deleted]', body: '[source deleted]' },
  candidate_snapshot: [],
}

describe('story-sourced eval cases', () => {
  it('hides, stamps and expires a case captured from a story ID once the story is deleted', async () => {
    const { admin, evalSetId, storyId, rssFeedItemId, capture } = await suite()
    await setTestItemStoryId(rssFeedItemId, storyId)
    const caseId = await capture({ kind: 'story', id: storyId })
    expect(await readSource(caseId)).toMatchObject({
      source_story_id: storyId,
      source_post_id: null,
      source_visibility: 'public',
      source_deleted_at: null,
    })

    await deleteTestStory(storyId)
    expect((await listEvalCases(admin, evalSetId)).results).toMatchObject([redacted])
    // The platform runner can still replay the frozen input during the retention window.
    expect(
      (await getEvalCaseForRun(evalSetId, caseId, 'platform')).candidate_snapshot,
    ).toHaveLength(1)

    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { expiry_batch_size: 1 }))
    await withEvalCaseTransaction(async query => {
      await positionEvalRepairAbove(query, caseId)
      expect(await repairEvalCaseSources(query)).toBe(caseId)
      const stamped = (await readStoredEvalCase(caseId, query))?.fixture
      expect(stamped).toMatchObject({ source_deleted_at: expect.any(String) })
      await ageDeletedEvalCase(query, caseId, 91)
      await expireEvalCases(query, evalSetId)
      expect(await readStoredEvalCase(caseId, query)).toBeUndefined()
    })
  })

  it('records the story of a case captured from a story post that stays live', async () => {
    const { admin, evalSetId, storyId, rssFeedItemId, capture } = await suite()
    await setTestItemStoryId(rssFeedItemId, storyId)
    const postId = await insertTestPost({
      createdById: admin.id,
      postType: 'story',
      title: 'Story post',
      markdown: '',
      slug: crypto.randomUUID(),
    })
    await insertTestPostStory(postId, storyId, admin.id)
    const caseId = await capture({ kind: 'post', id: postId })
    expect(await readSource(caseId)).toMatchObject({
      source_story_id: storyId,
      source_post_id: postId,
    })

    await deleteTestStory(storyId)
    expect((await listEvalCases(admin, evalSetId)).results).toMatchObject([redacted])
  })

  it('keeps a story without a discoverable article off bring-your-own-key runs', async () => {
    const { admin, evalSetId, storyId, capture } = await suite()
    const topic = await createTestTopic({
      user: admin,
      name: `Hidden story ${crypto.randomUUID()}`,
    })
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const item = await createTestRssFeedItemWithUrl(feedId)
    await setTestItemStoryId(item.id, storyId)
    await setTestStoryMemberSourceState(feedId, 'disabled')
    const caseId = await capture({ kind: 'story', id: storyId })
    expect(await readSource(caseId)).toMatchObject({ source_visibility: 'restricted' })
    await expect(getEvalCaseForRun(evalSetId, caseId, 'byo')).rejects.toMatchObject({ status: 403 })
  })

  it('refuses a capture whose story was deleted before the case was saved', async () => {
    const { admin, evalSetId, storyId, rssFeedItemId } = await suite()
    await setTestItemStoryId(rssFeedItemId, storyId)
    const source = { kind: 'story' as const, id: storyId }
    await expect(
      addEvalCase(
        admin,
        { evalSetId, source, expectedLabels: [], priority: 'high', required: true },
        async () => {},
        undefined,
        async () => {
          const captured = await captureStoryPost(source)
          await deleteTestStory(storyId)
          return captured
        },
      ),
    ).rejects.toMatchObject({ status: 409 })
  })
})
