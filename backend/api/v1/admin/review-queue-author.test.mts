import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  hardDeleteTestPosts,
  insertTestPost,
  createTestUser,
  addTestUserRole,
} from '@voucha/test-helpers'
import { runWithCredentialRequestContext } from '@modules/request-client-info'
import { getPrivateUserByAny } from '@services/users/get'
import { getRegisteredToolByName } from '@voucha/mcp/registry/index'
import { encodeCursor } from '@modules/pagination'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import type { PrivateUser } from '@services/users/types'

const REVIEW_QUEUE_ID_PREFIX = getMinUuidv7ForDate(new Date('9997-12-31T23:59:59.000Z')).slice(
  0,
  14,
)

function createAdjacentReviewQueueIds() {
  const prefix = crypto.randomUUID().replaceAll('-', '').slice(0, 9)
  return {
    olderId: `${REVIEW_QUEUE_ID_PREFIX}7fff-8000-${prefix}001`,
    newerId: `${REVIEW_QUEUE_ID_PREFIX}7fff-8000-${prefix}002`,
    afterId: `${REVIEW_QUEUE_ID_PREFIX}7fff-8000-${prefix}003`,
  }
}

// Keep review-queue posts in an owned 4-digit-year window and delete them on finish so they neither
// produce 5-digit-year cursors in feed walks nor accumulate in unbounded growth reads.
const insertedPostIds: string[] = []
async function insertQueuePost(...args: Parameters<typeof insertTestPost>) {
  const id = await insertTestPost(...args)
  insertedPostIds.push(id)
  return id
}

const randomSuffix = () => Math.random().toString(36).slice(2, 10)

describe('review queue: author of an anonymous post', () => {
  let admin: PrivateUser
  let regularUser: PrivateUser
  let moderatorUser: PrivateUser
  let anonymousId: string
  let namedId: string
  let after: string

  beforeAll(async () => {
    const users = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
    ])
    admin = users[0]
    regularUser = users[1]
    await addTestUserRole(users[2].id, 'moderator')
    moderatorUser = (await getPrivateUserByAny(users[2].id))!
    const suffix = randomSuffix()
    const { olderId, newerId, afterId } = createAdjacentReviewQueueIds()
    after = encodeCursor({ id: afterId })
    ;[anonymousId, namedId] = await Promise.all([
      insertQueuePost({
        id: newerId,
        title: `review-queue-anonymous-${suffix}`,
        slug: `review-queue-anonymous-${suffix}`,
        createdById: regularUser.id,
        markdown: 'Anonymous post content',
        clearanceStatus: 'in_review',
        isAnonymous: true,
      }),
      insertQueuePost({
        id: olderId,
        title: `review-queue-named-${suffix}`,
        slug: `review-queue-named-${suffix}`,
        createdById: regularUser.id,
        markdown: 'Named post content',
        clearanceStatus: 'in_review',
      }),
    ])
  })

  afterAll(() => hardDeleteTestPosts(insertedPostIds))

  type QueueRow = { id: string; created_by_id: string | null }

  async function readRest(user: PrivateUser): Promise<QueueRow[]> {
    const request = createRequest()
    await request.authenticateAs(user)
    const response = await request
      .get(`/api/v1/posts/review-queue?limit=2&after=${encodeURIComponent(after)}`)
      .expect(200)
    return response.body.results
  }

  async function readTool(user: PrivateUser): Promise<QueueRow[]> {
    const output = await runWithCredentialRequestContext(
      { interface: 'mcp', credential: 'api_key', client: null, oauthClientId: null },
      () => getRegisteredToolByName('list_post_review_queue')!.function(user)({ limit: 2, after }),
    )
    return (output as { results: QueueRow[] }).results
  }

  it('is hidden from platform moderators', async () => {
    const results = await readRest(moderatorUser)
    expect(results.map(row => [row.id, row.created_by_id])).toEqual([
      [anonymousId, null],
      [namedId, regularUser.id],
    ])
    for (const row of results) expect(row).not.toHaveProperty('is_anonymous')
  })

  it.each([
    ['REST', readRest],
    ['MCP', readTool],
  ])('is shown to administrators over %s', async (_surface, readQueue) => {
    const results = await readQueue(admin)
    expect(results.map(row => [row.id, row.created_by_id])).toEqual([
      [anonymousId, regularUser.id],
      [namedId, regularUser.id],
    ])
  })

  it('is shown to a moderator who wrote the post', async () => {
    const suffix = randomSuffix()
    const { newerId, afterId } = createAdjacentReviewQueueIds()
    await insertQueuePost({
      id: newerId,
      title: `review-queue-own-${suffix}`,
      slug: `review-queue-own-${suffix}`,
      createdById: moderatorUser.id,
      markdown: 'Own anonymous post content',
      clearanceStatus: 'in_review',
      isAnonymous: true,
    })
    const request = createRequest()
    await request.authenticateAs(moderatorUser)
    const response = await request
      .get(
        `/api/v1/posts/review-queue?limit=1&after=${encodeURIComponent(encodeCursor({ id: afterId }))}`,
      )
      .expect(200)
    expect(response.body.results).toMatchObject([{ id: newerId, created_by_id: moderatorUser.id }])
  })
})
