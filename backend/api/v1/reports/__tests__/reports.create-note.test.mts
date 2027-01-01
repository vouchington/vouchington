import { describe, expect, it, onTestFinished, vi } from 'vitest'
import * as provider from '@modules/openai-utils/moderate'
import { createRequest } from '@voucha/test-helpers/api/server'
import { setFollowerDistributionNoteForTest } from '@voucha/test-helpers/sql-follower-distribution'
import { createModerationReport } from '@services/moderation-reports/create'
import { parseCreateModerationReportInput } from '@services/moderation-reports/parse'
import {
  beginTransaction,
  createOpenAIModerationResponse,
  createTestPost,
  createTestUser,
  followUser,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { deleteShare, processFollowerDistributionChunk } from '@services/follower-distributions'

async function signIn(user: Awaited<ReturnType<typeof createTestUser>>) {
  const request = createRequest()
  await request.authenticateAs(user)
  return request
}

/** A sender, one follower, and a way to share a post with a note and find it in the follower's feed. */
async function seedNotes() {
  const sender = await createTestUser()
  const author = await createTestUser()
  const reader = await createTestUser()
  await followUser(reader, sender)
  const senderRequest = await signIn(sender)
  const readerRequest = await signIn(reader)

  const check = vi
    .spyOn(provider, 'requestOpenAIModeration')
    .mockImplementation(async () => createOpenAIModerationResponse())
  onTestFinished(() => check.mockRestore())

  async function share(note: string) {
    const post = await createTestPost({ user: author, privacy: 'public' })
    const { body } = await senderRequest
      .post(`/api/v1/posts/${post.id}/shares`)
      .send({ note })
      .expect(202)
    const distributionId = body.distribution_id as string
    await processFollowerDistributionChunk(distributionId)
    const feed = await readerRequest.get('/api/v1/feeds/posts/follow_users').expect(200)
    const entry = (feed.body.results as Array<{ id: string; note?: string }>).find(
      result => result.note === note,
    )
    return { distributionId, deliveryId: entry!.id }
  }

  return { sender, reader, readerRequest, share }
}

async function readAsStaff(reportId: string) {
  const request = await signIn(await createTestUser({ extraRoles: ['moderator'] }))
  const { body } = await request.get(`/api/v1/reports/${reportId}`).expect(200)
  return body.report
}

describe('POST /api/v1/reports for a sender note', () => {
  it('keeps one report per note, each with the server copy of its text', async () => {
    const { sender, readerRequest, share } = await seedNotes()
    const first = await share('first note')
    const second = await share('second note')
    const report = (deliveryId: string | undefined, note?: string) =>
      readerRequest
        .post('/api/v1/reports')
        .send({ entityType: 'user', entityId: sender.id, reason: 'spam', note, deliveryId })

    const one = await report(first.deliveryId, 'my comment').expect(201)
    const two = await report(second.deliveryId).expect(201)
    const again = await report(first.deliveryId).expect(200)
    const account = await report(undefined).expect(201)

    expect(new Set([one.body.report.id, two.body.report.id, account.body.report.id]).size).toBe(3)
    expect(again.body).toMatchObject({ isDuplicate: true, report: { id: one.body.report.id } })
    expect(one.body.report).not.toHaveProperty('reported_note')
    await expect(readAsStaff(one.body.report.id)).resolves.toMatchObject({
      reported_note: 'first note',
      note: null,
    })
    await expect(readAsStaff(two.body.report.id)).resolves.toMatchObject({
      reported_note: 'second note',
    })
    await expect(readAsStaff(account.body.report.id)).resolves.toMatchObject({
      reported_note: null,
    })

    const own = await readerRequest.get('/api/v1/reports').expect(200)
    expect(own.body.results).not.toHaveLength(0)
    for (const listed of own.body.results) expect(listed).not.toHaveProperty('reported_note')
  })

  it('keeps the copy after the note is withdrawn', async () => {
    const { sender, readerRequest, share } = await seedNotes()
    const { distributionId, deliveryId } = await share('regrettable note')
    const report = () =>
      readerRequest
        .post('/api/v1/reports')
        .send({ entityType: 'user', entityId: sender.id, reason: 'harassment', deliveryId })

    const { body } = await report().expect(201)
    await deleteShare(sender.id, distributionId)
    await report().expect(200)

    await expect(readAsStaff(body.report.id)).resolves.toMatchObject({
      reported_note: 'regrettable note',
    })
  })

  it('reads the note on the transaction the caller holds', async () => {
    const { sender, reader, share } = await seedNotes()
    const { distributionId, deliveryId } = await share('committed note')
    const input = parseCreateModerationReportInput({
      entityType: 'user',
      entityId: sender.id,
      reason: 'spam',
      note: null,
      deliveryId,
    })

    await using query = await beginTransaction()
    // Only the caller's connection can see this text, so another pool connection cannot supply it.
    await setFollowerDistributionNoteForTest(distributionId, 'uncommitted note', { query })
    const { report } = await createModerationReport(reader, WEB_PROVENANCE, input, { query })
    await query.commit()

    await expect(readAsStaff(report.id)).resolves.toMatchObject({
      reported_note: 'uncommitted note',
    })
  })

  it('accepts a delivery only from its recipient and for its sender', async () => {
    const { sender, readerRequest, share } = await seedNotes()
    const { deliveryId } = await share('private note')
    const stranger = await signIn(await createTestUser())
    const other = await createTestUser()
    const body = { entityType: 'user', entityId: sender.id, reason: 'spam', deliveryId }

    await stranger.post('/api/v1/reports').send(body).expect(404)
    await readerRequest
      .post('/api/v1/reports')
      .send({ ...body, entityId: other.id })
      .expect(404)
    await readerRequest
      .post('/api/v1/reports')
      .send({ ...body, deliveryId: sender.id })
      .expect(404)
    const post = await createTestPost({ user: other, privacy: 'public' })
    await readerRequest
      .post('/api/v1/reports')
      .send({ ...body, entityType: 'post', entityId: post.id })
      .expect(422)
  })
})
