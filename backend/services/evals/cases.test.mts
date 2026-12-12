import { describe, it, expect, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createClassifierFixtureData } from '../../test-helpers/data-stores/psql/classifier-fixture-data.mts'
import { readStoredEvalCase } from '../../test-helpers/data-stores/psql/eval-cases.mts'
import {
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../test-helpers/entities/communities.mts'
import { insertTestPost } from '../../test-helpers/entities/posts.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { deletePost } from '../posts/delete.mts'
import { getPostByAny } from '../posts/get.mts'
import { deleteUser } from '../users/delete.mts'
import { addEvalCase, createEvalSet, getEvalCaseForRun, listEvalCases } from './cases.mts'
import { evalConfig } from './config.mts'

const grading = { expectedLabels: ['topic'], priority: 'high', required: true } as const
async function createSuite() {
  onTestFinished(
    overrideDynamicConfigFieldsForTest(evalConfig, {
      admin_enabled: true,
      moderator_enabled: true,
      max_cases: 2,
    }),
  )
  const admin = await createTestUser({ administrator: true })
  const { classifierId, rssFeedItemId, communityId } = await createClassifierFixtureData()
  const evalSetId = await createEvalSet(admin.id, {
    classifierId,
    communityId: null,
    graderKind: 'topics',
  })
  return { admin, classifierId, evalSetId, rssFeedItemId, communityId }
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

  it('restricts private sources to their own community or an admin-only global set', async () => {
    const { admin, evalSetId, classifierId, communityId } = await createSuite()
    const author = await createTestUser()
    const privateCommunity = await insertTestCommunity({
      createdById: author.id,
      visibility: 'private',
    })
    const source = await postSource(author.id, privateCommunity.id)
    const other = await createEvalSet(admin.id, {
      communityId,
      classifierId,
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
      classifierId,
      graderKind: 'classifier',
    })
    await addEvalCase(author.id, { evalSetId: own, source, ...grading })
    const id = await addEvalCase(admin.id, { evalSetId, source, ...grading })
    await expect(listEvalCases(author.id, evalSetId)).rejects.toMatchObject({ status: 403 })
    await expect(getEvalCaseForRun(evalSetId, id, 'byo')).rejects.toMatchObject({ status: 403 })
    expect((await getEvalCaseForRun(evalSetId, id, 'platform')).source_visibility).toBe('private')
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
})
