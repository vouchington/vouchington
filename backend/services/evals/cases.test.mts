import { isPostInPublicEligibilityView } from '../../test-helpers/post-publication.mts'
import { describe, it, expect, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierCommunityPromptFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { createTestMembership } from '@voucha/test-helpers'
import { moderatorEvalsConfig } from './moderator-evals-config.mts'
import { claimCommunityClassifierSlot } from '../classifiers/community-slots.mts'
import {
  readStoredEvalCase,
  setEvalRssSource,
} from '../../test-helpers/data-stores/psql/eval-cases.mts'
import {
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../test-helpers/entities/communities.mts'
import {
  insertTestPendingCommunityPostReview,
  updateTestCommunityPostReviewState,
} from '../../test-helpers/entities/community-post-reviews.mts'
import { insertTestPost } from '../../test-helpers/entities/posts.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { deletePost } from '../posts/delete.mts'
import { getPostByAny } from '../posts/get.mts'
import { deleteUser } from '../users/delete.mts'
import { addEvalCase } from './cases.mts'
import { createEvalSet } from './sets.mts'
import { getEvalCaseForRun, listEvalCases } from './case-reads.mts'
import { evalConfig } from './config.mts'

const grading = { expectedLabels: ['topic'], priority: 'high', required: true } as const
async function createSuite() {
  onTestFinished(
    overrideDynamicConfigFieldsForTest(evalConfig, {
      admin_enabled: true,
      max_cases: 2,
    }),
  )
  onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
  const admin = await createTestUser({ administrator: true })
  const {
    classifierId,
    rssFeedItemId,
    communityId,
    communityPromptClassifierId,
    activateCommunityPromptConfiguration,
  } = await createClassifierCommunityPromptFixture()
  await insertTestCommunityMember({ communityId, userId: admin.id, role: 'moderator' })
  const evalSetId = await createEvalSet(admin.id, {
    classifierId,
    communityId: null,
    graderKind: 'classifier',
  })
  return {
    admin,
    classifierId,
    evalSetId,
    rssFeedItemId,
    communityId,
    communityPromptClassifierId,
    activateCommunityPromptConfiguration,
  }
}

async function postSource(createdById: string, communityId?: string) {
  const id = await insertTestPost({
    createdById,
    communityId,
    slug: `eval-${crypto.randomUUID()}`,
    title: 'Original title',
    markdown: 'Original body',
  })
  return { kind: 'post', id } as const
}

describe('eval cases', () => {
  it('hides a deleted post from the case browser but retains its original runner input', async () => {
    const { admin, evalSetId } = await createSuite()
    const author = await createTestUser()
    const source = await postSource(author.id)
    const id = await addEvalCase(admin.id, { evalSetId, source, ...grading })
    const post = await getPostByAny(source.id)
    await deletePost(author, post!)
    const stored = await readStoredEvalCase(id)
    expect(stored?.fixture).toMatchObject({ source_deleted_at: expect.any(String) })
    const { results } = await listEvalCases(admin.id, evalSetId)
    expect(results[0]?.input_snapshot).toEqual({
      title: '[source deleted]',
      body: '[source deleted]',
    })
    expect(JSON.stringify(results)).not.toContain('Original')
    expect((await getEvalCaseForRun(evalSetId, id, 'platform')).input_snapshot).toEqual({
      title: 'Original title',
      body: 'Original body',
    })
  })

  it('removes even a source author who also created the set and added the case', async () => {
    const { admin, evalSetId } = await createSuite()
    const source = await postSource(admin.id)
    const id = await addEvalCase(admin.id, { evalSetId, source, ...grading })
    await deleteUser(admin, admin)
    const stored = await readStoredEvalCase(id)
    expect(stored?.suite).toMatchObject({ created_by_id: null })
    expect(stored?.fixture).toMatchObject({ added_by_id: null, source_post_id: source.id })
    expect(JSON.stringify(stored)).not.toContain(admin.id)
  })

  it.each(['pending', 'rejected', 'unpublished', 'approved', 'missing'])(
    'checks a public community post before sharing it (review %s)',
    async state => {
      const { admin, evalSetId, communityPromptClassifierId, communityId } = await createSuite()
      const community = await insertTestCommunity({ createdById: admin.id, visibility: 'public' })
      const source = await postSource(admin.id, community.id)
      const review = { communityId: community.id, postId: source.id }
      if (state !== 'missing') await insertTestPendingCommunityPostReview(review)
      if (state === 'rejected')
        await updateTestCommunityPostReviewState({ ...review, rejectedAt: new Date() })
      if (state === 'approved' || state === 'unpublished') {
        await updateTestCommunityPostReviewState({
          ...review,
          approvedAt: new Date(),
          unpublishedAt: state === 'unpublished' ? new Date() : null,
        })
      }
      const other = await createEvalSet(admin.id, {
        communityId,
        classifierId: communityPromptClassifierId,
        graderKind: 'classifier',
      })
      const id = await addEvalCase(admin.id, { evalSetId, source, ...grading })
      const eligible = await isPostInPublicEligibilityView(source.id)
      expect(eligible).toBe(state === 'approved')
      const runnable = await getEvalCaseForRun(evalSetId, id, 'platform')
      expect(runnable.source_visibility).toBe(eligible ? 'public' : 'restricted')
      await expect(
        addEvalCase(admin.id, { evalSetId: other, source, ...grading }),
      ).rejects.toMatchObject({ status: 409 })
      if (eligible) return
      await expect(getEvalCaseForRun(evalSetId, id, 'byo')).rejects.toMatchObject({ status: 403 })
    },
  )

  it('restricts private sources to their own community or an admin-only global set', async () => {
    const {
      admin,
      evalSetId,
      communityPromptClassifierId,
      communityId,
      activateCommunityPromptConfiguration,
    } = await createSuite()
    const author = await createTestUser()
    const privateCommunity = await insertTestCommunity({
      createdById: author.id,
      visibility: 'private',
    })
    const source = await postSource(author.id, privateCommunity.id)
    const other = await createEvalSet(admin.id, {
      communityId,
      classifierId: communityPromptClassifierId,
      graderKind: 'classifier',
    })
    await expect(
      addEvalCase(admin.id, { evalSetId: other, source, ...grading }),
    ).rejects.toMatchObject({ status: 409 })
    await insertTestCommunityMember({
      communityId: privateCommunity.id,
      userId: author.id,
      role: 'moderator',
    })
    const own = await createEvalSet(author.id, {
      communityId: privateCommunity.id,
      classifierId: communityPromptClassifierId,
      graderKind: 'classifier',
    })
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    await createTestMembership({ user_id: author.id })
    expect(await claimCommunityClassifierSlot(author.id, privateCommunity.id)).toBe('ok')
    await activateCommunityPromptConfiguration()
    await addEvalCase(
      author.id,
      {
        evalSetId: own,
        source,
        ...grading,
        candidates: [{ key: 'topic', title: 'Topic', body: 'Is this on topic?' }],
      },
      async () => undefined,
    )
    const id = await addEvalCase(admin.id, { evalSetId, source, ...grading })
    await expect(listEvalCases(author.id, evalSetId)).rejects.toMatchObject({ status: 404 })
    await expect(getEvalCaseForRun(evalSetId, id, 'byo')).rejects.toMatchObject({ status: 403 })
    expect((await getEvalCaseForRun(evalSetId, id, 'platform')).source_visibility).toBe('private')
  })

  it('captures visible RSS media text after blank and markup-only fields', async () => {
    const { admin, evalSetId, rssFeedItemId } = await createSuite()
    await setEvalRssSource(rssFeedItemId, {
      title: 'Feed title',
      'content:encodedSnippet': '',
      contentSnippet: 'Ignore this summary',
      media_type: 'video',
      'content:encoded': '<p>&nbsp;</p>',
      description: '<br>',
      'media:description': 'Video description',
    })
    const id = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: rssFeedItemId },
      ...grading,
    })
    expect((await readStoredEvalCase(id))?.fixture).toMatchObject({
      input_snapshot: { title: 'Feed title', body: 'Video description', rss_media_type: 'video' },
    })
  })

  it.each(['admin', 'moderator'])('isolates the disabled %s gate', async gate => {
    const {
      admin,
      classifierId,
      evalSetId,
      communityId,
      communityPromptClassifierId,
      activateCommunityPromptConfiguration,
    } = await createSuite()
    const global = { classifierId, communityId: null, graderKind: 'classifier' } as const
    const community = { ...global, communityId, classifierId: communityPromptClassifierId }
    await activateCommunityPromptConfiguration()
    await createTestMembership({ user_id: admin.id })
    expect(await claimCommunityClassifierSlot(admin.id, communityId)).toBe('ok')
    const communitySetId = await createEvalSet(admin.id, community)
    const source = { kind: 'custom', title: 'Test', body: 'Body' } as const
    const input = { source, ...grading }
    const globalCase = await addEvalCase(admin.id, { evalSetId, ...input })
    const localId = await addEvalCase(
      admin.id,
      {
        evalSetId: communitySetId,
        ...input,
        candidates: [{ key: 'topic', title: 'Topic', body: 'Topic?' }],
      },
      async () => undefined,
    )
    const scopes = [
      { input: global, set: evalSetId, id: globalCase },
      { input: community, set: communitySetId, id: localId },
    ] as const
    onTestFinished(
      overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: gate !== 'moderator' }),
    )
    const off = scopes[gate === 'admin' ? 0 : 1]
    const on = scopes[gate === 'admin' ? 1 : 0]
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        admin_enabled: gate !== 'admin',
      }),
    )
    await expect(createEvalSet(admin.id, off.input)).rejects.toMatchObject({ status: 404 })
    await expect(listEvalCases(admin.id, off.set)).rejects.toMatchObject({ status: 404 })
    await expect(getEvalCaseForRun(off.set, off.id, 'platform')).rejects.toMatchObject({
      status: 403,
    })
    await expect(createEvalSet(admin.id, on.input)).resolves.toEqual(expect.any(String))
    expect((await listEvalCases(admin.id, on.set)).results).toMatchObject([{ id: on.id }])
    expect((await getEvalCaseForRun(on.set, on.id, 'platform')).id).toBe(on.id)
  })

  it('pages newest first and applies the configured case cap to RSS and custom inputs', async () => {
    const { admin, evalSetId, rssFeedItemId } = await createSuite()
    const first = await addEvalCase(admin.id, {
      evalSetId,
      source: { kind: 'rss', id: rssFeedItemId },
      ...grading,
    })
    const source = { kind: 'custom', title: 'Title', body: 'Body', author_id: admin.id } as const
    const candidate = { key: 'a', title: 'Story', body: 'Summary', user_id: admin.id }
    const input = { evalSetId, source, ...grading, candidates: [candidate] }
    const second = await addEvalCase(admin.id, input)
    await expect(addEvalCase(admin.id, input)).rejects.toMatchObject({ status: 409 })
    const latest = await listEvalCases(admin.id, evalSetId, { limit: 1 })
    expect(latest).toMatchObject({
      has_next_page: true,
      next_cursor: second,
      results: [{ id: second }],
    })
    const older = await listEvalCases(admin.id, evalSetId, {
      before: latest.next_cursor!,
      limit: 1,
    })
    expect(older).toMatchObject({
      has_next_page: false,
      next_cursor: null,
      results: [{ id: first }],
    })
    const runnable = await getEvalCaseForRun(evalSetId, second, 'byo')
    expect(runnable.candidate_snapshot).toEqual([{ key: 'a', title: 'Story', body: 'Summary' }])
    expect(JSON.stringify(runnable)).not.toContain(admin.id)
  })

  it('rejects invalid, duplicate, or blank classifier candidate inputs in addEvalCase', async () => {
    const { admin, evalSetId } = await createSuite()
    const base = {
      evalSetId,
      source: { kind: 'custom', title: 'Title', body: 'Body' } as const,
      ...grading,
    }
    for (const candidates of [
      [{ key: 'bad key', title: 'T', body: 'B' }],
      [
        { key: 'dup', title: 'A', body: 'A?' },
        { key: 'dup', title: 'B', body: 'B?' },
      ],
      [{ key: 'ok', title: ' ', body: '' }],
    ]) {
      await expect(addEvalCase(admin.id, { ...base, candidates })).rejects.toMatchObject({
        status: 422,
      })
    }
    const { storyClassifierId } = await createClassifierFixture()
    const choiceSetId = await createEvalSet(admin.id, {
      classifierId: storyClassifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    const choiceBase = { ...base, evalSetId: choiceSetId, expectedLabels: [] }
    await expect(
      addEvalCase(admin.id, {
        ...choiceBase,
        candidates: [{ key: 'none', title: 'T', body: 'B' }],
      }),
    ).rejects.toMatchObject({ status: 422 })
    await expect(
      addEvalCase(admin.id, { ...choiceBase, candidates: [{ key: 'a', title: 'T', body: 'B' }] }),
    ).resolves.toEqual(expect.any(String))
  })
})
