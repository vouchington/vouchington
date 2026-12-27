import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestCrawler, insertTestUrlHostname } from '@voucha/test-helpers'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { mergeTopicForTest, softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { createRequest } from '@voucha/test-helpers/api/server'
import { runWithCredentialRequestContext } from '@modules/request-client-info'
import { getRegisteredToolByName } from '@voucha/mcp/registry/index'

const MCP_ORIGIN = {
  interface: 'mcp' as const,
  credential: 'api_key' as const,
  client: null,
  oauthClientId: null,
}

describe('update_crawler topic references', () => {
  it.each(['missing', 'deleted'])(
    'returns 404 through REST and MCP for a %s topic',
    async state => {
      const admin = await createTestUser({ administrator: true })
      const hostnameId = await insertTestUrlHostname({
        hostname: `crawler-topic-${state}-${crypto.randomUUID()}.example.com`,
      })
      const crawlerId = await insertTestCrawler({
        hostnameId,
        description: 'Topic reference baseline',
      })
      const topicId =
        state === 'missing'
          ? crypto.randomUUID()
          : await insertTestTopic({
              createdById: admin.id,
              name: `Deleted topic ${crypto.randomUUID()}`,
              slug: `deleted-topic-${crypto.randomUUID()}`,
            })
      if (state === 'deleted') await softDeleteTopic(topicId, admin.id)
      const request = createRequest()
      await request.authenticateAs(admin)

      const rest = await request
        .patch(`/api/v1/crawlers/${crawlerId}`)
        .set('Content-Type', 'application/json')
        .send({ referral_program_id: topicId })

      const tool = getRegisteredToolByName('update_crawler')!
      const mcp = runWithCredentialRequestContext(MCP_ORIGIN, () =>
        tool.function(admin)({ id: crawlerId, updates: { referral_program_id: topicId } }),
      )

      expect(rest.status).toBe(404)
      await expect(mcp).rejects.toMatchObject({ status: 404, message: 'Topic not found' })
    },
  )

  it('returns matching REST and MCP errors for a merged source whose destination was deleted', async () => {
    const admin = await createTestUser({ administrator: true })
    const hostnameId = await insertTestUrlHostname({
      hostname: `crawler-topic-merged-${crypto.randomUUID()}.example.com`,
    })
    const crawlerId = await insertTestCrawler({ hostnameId, description: 'Merged topic baseline' })
    const sourceId = await insertTestTopic({
      createdById: admin.id,
      name: `Merged source ${crypto.randomUUID()}`,
      slug: `merged-source-${crypto.randomUUID()}`,
    })
    const destinationId = await insertTestTopic({
      createdById: admin.id,
      name: `Deleted destination ${crypto.randomUUID()}`,
      slug: `deleted-destination-${crypto.randomUUID()}`,
    })
    await mergeTopicForTest(sourceId, destinationId, admin.id)
    await softDeleteTopic(destinationId, admin.id)
    const request = createRequest()
    await request.authenticateAs(admin)

    const rest = await request
      .patch(`/api/v1/crawlers/${crawlerId}`)
      .set('Content-Type', 'application/json')
      .send({ referral_program_id: sourceId })
    const tool = getRegisteredToolByName('update_crawler')!
    const mcp = runWithCredentialRequestContext(MCP_ORIGIN, () =>
      tool.function(admin)({ id: crawlerId, updates: { referral_program_id: sourceId } }),
    )

    expect(rest.status).toBe(409)
    await expect(mcp).rejects.toMatchObject({ status: 409 })
  })
})

describe('update_crawler priority', () => {
  it('saves the maximum crawler priority and rejects overflow before writing', async () => {
    const admin = await createTestUser({ administrator: true })
    const hostnameId = await insertTestUrlHostname({
      hostname: `crawler-priority-${crypto.randomUUID()}.example.com`,
    })
    const id = await insertTestCrawler({ hostnameId, description: 'Priority boundary' })
    const tool = getRegisteredToolByName('update_crawler')!
    const update = (priority: number) =>
      runWithCredentialRequestContext(MCP_ORIGIN, () =>
        tool.function(admin)({ id, updates: { priority } }),
      )

    await expect(update(2_147_483_647)).resolves.toMatchObject({
      crawler: { priority: 2_147_483_647 },
    })
    await expect(update(2_147_483_648)).rejects.toMatchObject({
      status: 422,
    })
  })
})
