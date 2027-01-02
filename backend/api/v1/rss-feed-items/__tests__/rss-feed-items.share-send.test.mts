import { assert, describe, expect, it, onTestFinished, vi } from 'vitest'
import * as provider from '@modules/openai-utils/moderate'
import { swiftUserApiFixtureCases } from '@voucha/test-helpers/api-fixtures/swift-user-cases'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  countFollowerDistributionsForSenderForTest,
  createOpenAIModerationResponse,
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  followUser,
  suspendTestUser,
} from '@voucha/test-helpers'

describe('RSS feed item follower distribution routes', () => {
  it('matches the published response for a flagged RSS send note', async () => {
    const fixture = swiftUserApiFixtureCases.find(
      ({ id }) => id === 'native.rss-feed-items.followers.send-moderated',
    )
    assert.isDefined(fixture)
    const sender = await createTestUser()
    const follower = await createTestUser()
    await followUser(follower, sender)
    const { itemId } = await createRssFeedItemFixture()
    const request = createRequest()
    await request.authenticateAs(sender)
    const moderation = vi
      .spyOn(provider, 'requestOpenAIModeration')
      .mockResolvedValue(createOpenAIModerationResponse(true, { hate: true }))
    onTestFinished(() => moderation.mockRestore())

    const response = await request.post(`/api/v1/rss-feed-items/${itemId}/sends`).send({
      audience: 'selected_followers',
      recipient_user_ids: [follower.id],
      note: 'Example note',
    })

    expect(moderation).toHaveBeenCalled()
    expect(response.status).toBe(fixture.status)
    const { stack: _stack, ...publicBody } = response.body
    expect(publicBody).toEqual(fixture.body)
  })

  it('rejects blank share notes without creating a distribution', async () => {
    const [{ itemId }, sender] = await Promise.all([createRssFeedItemFixture(), createTestUser()])
    const request = createRequest()
    await request.authenticateAs(sender)
    await request.post(`/api/v1/rss-feed-items/${itemId}/shares`).send({ note: '   ' }).expect(400)
    await expect(countFollowerDistributionsForSenderForTest(sender.id)).resolves.toBe(0)
  })

  it('accepts a bodyless RSS feed item share request', async () => {
    const { itemId } = await createRssFeedItemFixture()
    const sender = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(sender)

    const response = await request.post(`/api/v1/rss-feed-items/${itemId}/shares`).expect(202)

    expect(response.body).toMatchObject({ status: 'accepted' })
    expect(response.body.distribution_id).toEqual(expect.any(String))
  })

  it('queues a selected follower RSS feed item send distribution', async () => {
    const { itemId } = await createRssFeedItemFixture()
    const sender = await createTestUser()
    const follower = await createTestUser()
    await followUser(follower, sender)
    const request = createRequest()
    await request.authenticateAs(sender)

    const response = await request
      .post(`/api/v1/rss-feed-items/${itemId}/sends`)
      .send({ audience: 'selected_followers', recipient_user_ids: [follower.id] })
      .expect(202)

    expect(response.body).toMatchObject({ status: 'accepted' })
    expect(response.body.distribution_id).toEqual(expect.any(String))
  })

  it('rejects a malformed send body without creating a distribution', async () => {
    const { itemId } = await createRssFeedItemFixture()
    const sender = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(sender)
    const before = await countFollowerDistributionsForSenderForTest(sender.id)

    await request
      .post(`/api/v1/rss-feed-items/${itemId}/sends`)
      .send({ audience: 'selected_followers', recipient_user_ids: [], unexpected: true })
      .expect(422)

    await expect(countFollowerDistributionsForSenderForTest(sender.id)).resolves.toBe(before)
  })

  it('masks a missing item before malformed send body diagnostics', async () => {
    const sender = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(sender)
    const before = await countFollowerDistributionsForSenderForTest(sender.id)

    await request
      .post(`/api/v1/rss-feed-items/${crypto.randomUUID()}/sends`)
      .send({ audience: 'selected_followers', recipient_user_ids: [] })
      .expect(404)

    await expect(countFollowerDistributionsForSenderForTest(sender.id)).resolves.toBe(before)
  })

  it('masks a missing item before an unparseable send body', async () => {
    const sender = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(sender)

    await request
      .post(`/api/v1/rss-feed-items/${crypto.randomUUID()}/sends`)
      .set('content-type', 'application/json')
      .send('{not json')
      .expect(404)
  })

  it('rejects an unparseable send body for an existing item without a distribution', async () => {
    const { itemId } = await createRssFeedItemFixture()
    const sender = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(sender)
    const before = await countFollowerDistributionsForSenderForTest(sender.id)

    const response = await request
      .post(`/api/v1/rss-feed-items/${itemId}/sends`)
      .set('content-type', 'application/json')
      .send('{not json')

    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(response.status).toBeLessThan(500)
    await expect(countFollowerDistributionsForSenderForTest(sender.id)).resolves.toBe(before)
  })

  it.each(['shares', 'sends'])('rejects suspended users from RSS feed item %s', async action => {
    const { itemId } = await createRssFeedItemFixture()
    const sender = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(sender)
    await suspendTestUser(sender.id)
    const before = await countFollowerDistributionsForSenderForTest(sender.id)

    const pending = request.post(`/api/v1/rss-feed-items/${itemId}/${action}`)
    if (action === 'sends') pending.send({ audience: 'all_followers' })
    await pending.expect(403)

    await expect(countFollowerDistributionsForSenderForTest(sender.id)).resolves.toBe(before)
  })
})

async function createRssFeedItemFixture(): Promise<{ itemId: string }> {
  const topic = await createTestTopic()
  const feedId = await createTestRssFeedWithTiming(topic.id)
  const item = await createTestRssFeedItemWithUrl(feedId)
  return { itemId: item.id }
}
