import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPost,
} from '@voucha/test-helpers'
import { runWithCredentialRequestContext } from '@modules/request-client-info'
import { getRegisteredToolByName } from '@voucha/mcp/registry/index'
import type { PrivateUser } from '@services/users/types'

type Cluster = { entity_id: string; about_community_moderator: boolean }
type Page = { results: Cluster[]; page_info: { has_next_page: boolean; end_cursor: string | null } }
type Read = (user: PrivateUser, query: Record<string, string>) => Promise<unknown>

describe('clustered staff reports: anonymous post by a community moderator', () => {
  let admin: PrivateUser
  let platformModerator: PrivateUser
  let anonymousId: string
  let namedId: string
  let ownAnonymousId: string

  beforeAll(async () => {
    const users = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser(),
      createTestUser(),
    ])
    const [, , owner, reporter] = users
    ;[admin, platformModerator] = users
    const community = await insertTestCommunity({ createdById: owner.id })
    await Promise.all(
      [
        { userId: owner.id, role: 'owner' as const },
        { userId: platformModerator.id, role: 'moderator' as const },
      ].map(member => insertTestCommunityMember({ communityId: community.id, ...member })),
    )
    const report = async (createdById: string, isAnonymous: boolean) => {
      const postId = await insertTestPost({
        createdById,
        communityId: community.id,
        slug: `report-anonymous-moderator-${crypto.randomUUID()}`,
        title: 'Reported post',
        markdown: 'Reported content',
        isAnonymous,
      })
      await insertTestModerationReport({
        reporterUserId: reporter.id,
        entityType: 'post',
        entityId: postId,
      })
      return postId
    }
    ;[anonymousId, namedId, ownAnonymousId] = await Promise.all([
      report(owner.id, true),
      report(owner.id, false),
      report(platformModerator.id, true),
    ])
  })

  const readRest: Read = async (user, query) => {
    const request = createRequest()
    await request.authenticateAs(user)
    const search = new URLSearchParams({ ...query, limit: '100' })
    return (await request.get(`/api/v1/reports?${search.toString()}`).expect(200)).body
  }

  const readTool: Read = async (user, query) =>
    runWithCredentialRequestContext(
      { interface: 'mcp', credential: 'api_key', client: null, oauthClientId: null },
      () =>
        getRegisteredToolByName('list_moderation_reports')!.function(user)({
          ...query,
          limit: 100,
        }),
    )

  /** MCP wraps the page; REST returns it as the body. */
  function findPage(body: unknown): unknown {
    if (!body || typeof body !== 'object') return undefined
    if ('results' in body) return body
    return Object.values(body).map(findPage).find(Boolean)
  }

  // Other test files file reports at the same time, so follow the cursor to the end or until
  // every post shows. A post that the filter leaves out makes it read every page.
  async function readClusters(
    read: Read,
    user: PrivateUser,
    query: Record<string, string>,
    missing = [anonymousId, namedId, ownAnonymousId],
  ): Promise<Cluster[]> {
    const body = await read(user, { ...query, cluster: 'entity', sort: 'created_at_desc' })
    expect(JSON.stringify(body)).not.toContain('is_anonymous')
    const { results, page_info } = findPage(body) as Page
    const unseen = missing.filter(id => !results.some(row => row.entity_id === id))
    if (unseen.length === 0 || !page_info.has_next_page) return results
    const next = { ...query, after: page_info.end_cursor! }
    return results.concat(await readClusters(read, user, next, unseen))
  }

  /** The flag of the anonymous, named and platform moderator's own post; undefined when absent. */
  function flags(clusters: Cluster[]) {
    return [anonymousId, namedId, ownAnonymousId].map(
      id => clusters.find(cluster => cluster.entity_id === id)?.about_community_moderator,
    )
  }

  describe.each([
    ['REST', readRest],
    ['MCP', readTool],
  ])('over %s', (_surface, read) => {
    it('does not say whether an anonymous author moderates the community', async () => {
      expect(flags(await readClusters(read, platformModerator, {}))).toEqual([false, true, true])
    })

    it('says so to administrators', async () => {
      expect(flags(await readClusters(read, admin, {}))).toEqual([true, true, true])
    })
  })

  // The agent tool takes no moderator filter.
  describe('over REST, filtered to community moderators', () => {
    const filtered = { about_community_moderator: 'true' }

    it('leaves out anonymous posts for platform moderators, except their own', async () => {
      const clusters = await readClusters(readRest, platformModerator, filtered)
      expect(flags(clusters)).toEqual([undefined, true, true])
    })

    it('keeps them for administrators', async () => {
      expect(flags(await readClusters(readRest, admin, filtered))).toEqual([true, true, true])
    })
  })
})
