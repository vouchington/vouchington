import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createSystemUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createTestTopicRecommendation } from '@voucha/test-helpers/topic-recommendation-fixtures'
import { createClassifierFixtureData } from '../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import { hardDeleteTestPost } from '../../test-helpers/entities/posts-deletion.mts'
import {
  deletePostBeforeEvalCapture,
  readStoredEvalCase,
} from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { deleteTestPost, insertTestPost } from '../../test-helpers/entities/posts.mts'
import { insertTestPostStory } from '../../test-helpers/entities/post-stories.mts'
import { setTestItemStoryId } from '../../test-helpers/entities/stories.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { softDeleteUser } from '../../test-helpers/entities/users-lifecycle.mts'
import { removeCommentAsAgent } from '../posts/agent-moderate.mts'
import {
  deletePendingRecommendation,
  prepareTopicRecommendation,
} from '../topic-recommendations/index.mts'
import { MODERATION_SYSTEM_USERNAME } from '../users/constants.mts'
import { addEvalCase } from './cases.mts'
import { createEvalSet } from './sets.mts'
import { getEvalCaseForRun, listEvalCases } from './case-reads.mts'
import { evalConfig } from './config.mts'

async function suite() {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const { classifierId, storyId, rssFeedItemId, postId } = await createClassifierFixtureData()
  const evalSetId = await createEvalSet(admin.id, {
    classifierId,
    communityId: null,
    graderKind: 'classifier',
  })
  const capture = (id: string) =>
    addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'post', id },
      priority: 'high',
      required: true,
      expectedLabels: ['topic'],
    })
  return { admin, evalSetId, storyId, rssFeedItemId, postId, capture }
}

describe('eval post sources', () => {
  it('allows BYO only while the story has a discoverable source at capture', async () => {
    const { admin, evalSetId, storyId, rssFeedItemId, capture } = await suite()
    const id = await insertTestPost({
      createdById: admin.id,
      postType: 'story',
      title: 'Story',
      markdown: '',
      slug: crypto.randomUUID(),
    })
    await insertTestPostStory(id, storyId, admin.id)
    const hidden = await capture(id)
    await expect(getEvalCaseForRun(evalSetId, hidden, 'byo')).rejects.toMatchObject({ status: 403 })
    await setTestItemStoryId(rssFeedItemId, storyId)
    const published = await capture(id)
    expect((await getEvalCaseForRun(evalSetId, published, 'byo')).source_visibility).toBe('public')
  })

  it('restricts a live post whose author was deleted', async () => {
    const { evalSetId, capture } = await suite()
    const author = await createTestUser()
    const id = await insertTestPost({
      createdById: author.id,
      title: 'Post',
      markdown: 'Text',
      slug: crypto.randomUUID(),
    })
    await softDeleteUser(author.id)
    const caseId = await capture(id)
    expect((await getEvalCaseForRun(evalSetId, caseId, 'platform')).source_visibility).toBe(
      'restricted',
    )
  })

  it('preserves a captured comment deletion time when its root is purged', async () => {
    const { admin, postId, capture } = await suite()
    const comment = await insertTestPost({
      createdById: admin.id,
      title: 'Comment',
      markdown: 'Text',
      slug: crypto.randomUUID(),
      postType: 'comment',
      rootId: postId,
      parentId: postId,
    })
    const caseId = await capture(comment)
    const deletedAt = await deletePostBeforeEvalCapture(comment)
    await hardDeleteTestPost(postId)
    const row = await readStoredEvalCase(caseId)
    expect(row?.fixture).toMatchObject({ source_post_id: null })
    expect(new Date((row!.fixture as { source_deleted_at: string }).source_deleted_at)).toEqual(
      deletedAt,
    )
  })

  it('redacts a moderated comment before repair', async () => {
    const { admin, evalSetId, postId, capture } = await suite()
    await createSystemUser(MODERATION_SYSTEM_USERNAME)
    const id = await insertTestPost({
      createdById: admin.id,
      title: 'Comment',
      markdown: 'Text',
      slug: crypto.randomUUID(),
      postType: 'comment',
      rootId: postId,
      parentId: postId,
    })
    const caseId = await capture(id)
    await removeCommentAsAgent(id)
    expect((await listEvalCases(admin.id, evalSetId)).results).toMatchObject([
      { input_snapshot: { title: '[source deleted]', body: '[source deleted]' } },
    ])
    expect((await readStoredEvalCase(caseId))?.fixture).toMatchObject({
      source_deleted_at: null,
    })
  })

  it('leaves a withdrawn recommendation for bounded repair', async () => {
    const { admin, evalSetId, capture } = await suite()
    const user = await createTestUser()
    const suffix = crypto.randomUUID()
    const post = await createTestTopicRecommendation(
      prepareTopicRecommendation,
      user,
      WEB_PROVENANCE,
      {
        markdown: 'Withdraw this recommendation',
        topic_title: `New topic ${suffix}`,
        topic_slug: `topic-${suffix}`,
      },
    )
    const caseId = await capture(post.id)
    await deletePendingRecommendation(user, post)
    expect((await listEvalCases(admin.id, evalSetId)).results).toMatchObject([
      { input_snapshot: { title: '[source deleted]', body: '[source deleted]' } },
    ])
    expect((await readStoredEvalCase(caseId))?.fixture).toMatchObject({
      source_deleted_at: null,
    })
  })

  it('redacts a post deleted outside the normal service before repair', async () => {
    const { admin, evalSetId, postId, capture } = await suite()
    const caseId = await capture(postId)
    await deleteTestPost(postId)
    expect((await readStoredEvalCase(caseId))?.fixture).toMatchObject({
      source_deleted_at: null,
    })
    expect((await listEvalCases(admin.id, evalSetId)).results).toMatchObject([
      {
        input_snapshot: { title: '[source deleted]', body: '[source deleted]' },
      },
    ])
  })
})
