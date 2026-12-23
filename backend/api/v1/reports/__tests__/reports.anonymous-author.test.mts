import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertTestModerationReport, insertTestPost } from '@voucha/test-helpers'
import { runWithCredentialRequestContext } from '@modules/request-client-info'
import { getRegisteredToolByName } from '@voucha/mcp/registry/index'
import type { PrivateUser } from '@services/users/types'

type Target = { entity_id: string; target_user_id: string | null }
type Cluster = Target & { reports: Target[] }

describe('staff reports: author of an anonymous post', () => {
  let admin: PrivateUser
  let moderator: PrivateUser
  let author: PrivateUser
  let anonymousId: string
  let namedId: string
  let ownId: string
  let reportedUserId: string

  beforeAll(async () => {
    let reporter: PrivateUser
    let reportedUser: PrivateUser
    ;[admin, moderator, author, reporter, reportedUser] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    reportedUserId = reportedUser.id
    const insert = (createdById: string, isAnonymous: boolean) =>
      insertTestPost({
        createdById,
        slug: `report-anonymous-author-${crypto.randomUUID()}`,
        title: 'Reported post',
        markdown: 'Reported content',
        isAnonymous,
      })
    ;[anonymousId, namedId, ownId] = await Promise.all([
      insert(author.id, true),
      insert(author.id, false),
      insert(moderator.id, true),
    ])
    for (const entityId of [anonymousId, namedId, ownId]) {
      await insertTestModerationReport({
        reporterUserId: reporter.id,
        entityType: 'post',
        entityId,
      })
    }
    await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'user',
      entityId: reportedUserId,
    })
  })

  type Page<T> = { results: T[]; page_info: { has_next_page: boolean; end_cursor: string | null } }
  type Read = (user: PrivateUser, query: Record<string, string>) => Promise<unknown>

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

  // Other test files file reports at the same time, so follow the cursor until every target shows.
  async function readPages<T extends Target>(
    read: Read,
    user: PrivateUser,
    query: Record<string, string>,
    missing = [anonymousId, namedId, ownId, reportedUserId],
  ): Promise<T[]> {
    const body = await read(user, { ...query, sort: 'created_at_desc' })
    expect(JSON.stringify(body)).not.toContain('is_anonymous')
    const { results, page_info } = findPage(body) as Page<T>
    const unseen = missing.filter(id => !results.some(row => row.entity_id === id))
    if (unseen.length === 0 || !page_info.has_next_page) return results
    const next = { ...query, after: page_info.end_cursor! }
    return results.concat(await readPages<T>(read, user, next, unseen))
  }

  function authors(rows: Target[]) {
    return [anonymousId, namedId, ownId, reportedUserId].map(
      id => rows.find(row => row.entity_id === id)?.target_user_id,
    )
  }

  /** MCP wraps the page; REST returns it as the body. */
  function findPage(body: unknown): unknown {
    if (!body || typeof body !== 'object') return undefined
    if ('results' in body) return body
    for (const value of Object.values(body)) {
      const found = findPage(value)
      if (found) return found
    }
    return undefined
  }

  describe.each([
    ['REST', readRest],
    ['MCP', readTool],
  ])('over %s', (_surface, read) => {
    it.each([
      ['moderator', () => moderator, () => [null, author.id, moderator.id, reportedUserId]],
      ['administrator', () => admin, () => [author.id, author.id, moderator.id, reportedUserId]],
    ])('shows a %s the permitted authors', async (_role, viewer, expected) => {
      const flat = await readPages(read, viewer(), {})
      expect(authors(flat)).toEqual(expected())

      const clustered = await readPages<Cluster>(read, viewer(), { cluster: 'entity' })
      expect(authors(clustered)).toEqual(expected())
      expect(authors(clustered.flatMap(cluster => cluster.reports))).toEqual(expected())
    })
  })
})
