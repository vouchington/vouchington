import { describe, expect, it } from 'vitest'
import {
  elapseTestPostProofDeadline,
  hasTestPostProof,
} from '@voucha/test-helpers/entities/post-proof'
import { createRequest } from '@voucha/test-helpers/api/server'
import { withPostgresQueryFailureForTest } from '@voucha/test-helpers/postgres-query-failure'
import { deliverModerationAppealForTest } from '@voucha/test-helpers/services/moderation-appeals/resolution.fixtures'
import {
  createTestMembership,
  getTestPrivateUserById,
  createTestUser,
  insertTestPost,
  insertTestVerifiedIdentity,
  setUserVerificationFields,
  setPostModerationComplete,
  setPostSpamDetectionComplete,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createModerationReport } from '@services/moderation-reports/create'
import { getModerationReportById } from '@services/moderation-reports/get-by-id'
import { expirePostProofRequest } from '@services/posts/proof-expiry'
import { getPostByAny } from '@services/posts/get'
import { listNotifications } from '@services/notifications'
import { updateClearanceStatus } from '@services/post-clearance/update-status'
import { setPostClearanceStatus } from '@services/post-clearance/set-status'
import { getModerationSystemUserId } from '@services/users/system-users'
import { checkPostClearance } from '@services/post-clearance'
const examplePdf = Buffer.from('%PDF-1.7\n% example evidence\n%%EOF\n')
async function createProofPost(postType: 'discussion' | 'story' | 'blog_post' = 'discussion') {
  const author = await createTestUser()
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `post-proof-${crypto.randomUUID()}`,
    postType,
    title: 'Post evidence test',
    markdown: postType === 'story' ? '' : 'Post evidence stays private.',
  })
  const authorRequest = createRequest()
  await authorRequest.authenticateAs(author)
  return { postId, author, authorRequest, proofPath: `/api/v1/posts/${postId}/proof` }
}
async function createProofFlag(postId: string) {
  const reporter = await createTestUser()
  const nonce = crypto.randomUUID()
  await insertTestVerifiedIdentity(
    reporter.id,
    nonce.replaceAll('-', '').padEnd(64, '0'),
    `vs_${nonce}`,
  )
  await setUserVerificationFields(reporter.id, {
    verificationStatus: 'verified',
    verifiedBadgeVisible: false,
  })
  await createTestMembership({ user_id: reporter.id, plan: 'plus' })
  const { report } = await createModerationReport(reporter, WEB_PROVENANCE, {
    entityType: 'post',
    entityId: postId,
    reason: 'proof',
    note: null,
  })
  return report
}
describe('post proof', () => {
  it('only lets administrators read proof and publishes verification until the author removes it', async () => {
    const { postId, authorRequest, proofPath } = await createProofPost()
    const [admin, moderator] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ extraRoles: ['moderator'] }),
    ])
    const adminRequest = createRequest()
    const moderatorRequest = createRequest()
    await Promise.all([
      adminRequest.authenticateAs(admin),
      moderatorRequest.authenticateAs(moderator),
    ])
    const report = await createProofFlag(postId)
    const deadline = new Date(Date.now() + 8 * 24 * 60 * 60_000).toISOString()
    await moderatorRequest
      .post(`/api/v1/reports/${report.id}/proof-request`)
      .send({ deadline })
      .expect(204)
    await authorRequest
      .get(proofPath)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({ proofRequestedUntil: deadline, hasProof: false })
      })
    const critical = await createModerationReport(
      (await getTestPrivateUserById(report.reporter_user_id))!,
      WEB_PROVENANCE,
      {
        entityType: 'post',
        entityId: postId,
        reason: 'illegal_content',
        note: 'An independent concern requiring immediate review',
      },
    )
    expect(critical.report).toMatchObject({ reason: 'illegal_content' })
    expect(critical.report.id).not.toBe(report.id)
    await authorRequest
      .post(proofPath)
      .send({ contentBase64: Buffer.from('plain text').toString('base64') })
      .expect(422)
    await authorRequest
      .post(proofPath)
      .send({ contentBase64: examplePdf.toString('base64') })
      .expect(204)
    await Promise.all([
      authorRequest.get(`${proofPath}/file`).expect(403),
      moderatorRequest.get(`${proofPath}/file`).expect(403),
      createRequest().get(`${proofPath}/file`).expect(401),
    ])
    const download = await adminRequest
      .get(`${proofPath}/file`)
      .expect('Cache-Control', 'private, no-store')
      .expect('Content-Disposition', 'attachment; filename="proof.pdf"')
      .expect(200)
      .expect(({ body }) => expect(body).toEqual(examplePdf))
    const { body } = await adminRequest.get(proofPath).expect(200)
    expect(body.canVerify).toBe(true)
    expect(download.headers['x-proof-id']).toBe(body.proofId)
    await adminRequest.post(`${proofPath}/verify`).send({ proofId: body.proofId }).expect(204)
    await expect(getModerationReportById(report.id, { primary: true })).resolves.toMatchObject({
      status: 'reviewed',
    })
    await expect(getPostByAny(postId, { readOnly: false })).resolves.toMatchObject({
      proof_verified: true,
    })
    await authorRequest.delete(proofPath).expect(204)
    await adminRequest.get(`${proofPath}/file`).expect(404)
    await expect(getPostByAny(postId, { readOnly: false })).resolves.toMatchObject({
      proof_verified: false,
    })
  })
  it('refuses self verification and stale attachment identities', async () => {
    const admin = await createTestUser({ administrator: true })
    const postId = await insertTestPost({
      createdById: admin.id,
      postType: 'discussion',
      slug: `own-proof-${crypto.randomUUID()}`,
      title: 'Own proof',
      markdown: 'Own proof',
    })
    const authorRequest = createRequest()
    await authorRequest.authenticateAs(admin)
    const proofPath = `/api/v1/posts/${postId}/proof`
    await authorRequest
      .post(proofPath)
      .send({ contentBase64: examplePdf.toString('base64') })
      .expect(204)
    const first = await authorRequest.get(`${proofPath}/file`).expect(200)
    const state = await authorRequest.get(proofPath).expect(200)
    expect(state.body.canVerify).toBe(false)
    await authorRequest
      .post(`${proofPath}/verify`)
      .send({ proofId: first.headers['x-proof-id'] })
      .expect(403)
    await authorRequest.delete(proofPath).expect(204)
    await authorRequest
      .post(proofPath)
      .send({ contentBase64: examplePdf.toString('base64') })
      .expect(204)
    const otherAdmin = createRequest()
    await otherAdmin.authenticateAs(await createTestUser({ administrator: true }))
    await otherAdmin
      .post(`${proofPath}/verify`)
      .send({ proofId: first.headers['x-proof-id'] })
      .expect(409)
    const replacement = await otherAdmin.get(`${proofPath}/file`).expect(200)
    expect(replacement.headers['x-proof-id']).not.toBe(first.headers['x-proof-id'])
    await otherAdmin
      .post(`${proofPath}/verify`)
      .send({ proofId: replacement.headers['x-proof-id'] })
      .expect(204)
  })

  it('preserves held evidence through deletion attempts and erases it when the hold is lifted and the post is deleted', async () => {
    const { postId, authorRequest, proofPath } = await createProofPost()
    const admin = await createTestUser({ administrator: true })
    const adminRequest = createRequest()
    await adminRequest.authenticateAs(admin)
    await authorRequest
      .post(proofPath)
      .send({ contentBase64: examplePdf.toString('base64') })
      .expect(204)
    await adminRequest.post(`${proofPath}/hold`).send({ caseReference: 'Case 2026-01' }).expect(204)
    await authorRequest.delete(proofPath).expect(409)
    await authorRequest.delete(`/api/v1/posts/${postId}`).expect(409)
    await adminRequest.get(`${proofPath}/file`).expect(200)
    await adminRequest.delete(`${proofPath}/hold`).expect(204)
    await authorRequest.delete(`/api/v1/posts/${postId}`).expect(204)
    await expect(hasTestPostProof(postId)).resolves.toBe(false)
    await expect(expirePostProofRequest(postId, crypto.randomUUID())).resolves.toBe(false)
  })

  it.each([
    ['story', 'story'],
    ['blog_post', 'blog-post'],
  ] as const)('links proof requests for %s to their post page', async (postType, route) => {
    const { postId, author } = await createProofPost(postType)
    const admin = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(admin)
    const report = await createProofFlag(postId)
    await request
      .post(`/api/v1/reports/${report.id}/proof-request`)
      .send({ deadline: new Date(Date.now() + 8 * 24 * 60 * 60_000).toISOString() })
      .expect(204)

    const page = await listNotifications(author.id, { readOnly: false })
    expect(Object.values(page.notifications)).toContainEqual(
      expect.objectContaining({
        kind: 'post_proof_requested',
        target_path: `/${route}/${postId}`,
      }),
    )
  })

  it('uses the existing appealable removal path after an unanswered proof request expires', async () => {
    const { postId, author, authorRequest } = await createProofPost()
    const admin = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(admin)
    const report = await createProofFlag(postId)
    await request
      .post(`/api/v1/reports/${report.id}/proof-request`)
      .send({ deadline: new Date(Date.now() + 8 * 24 * 60 * 60_000).toISOString() })
      .expect(204)
    // Move only this fixture's deadline past the clock to exercise elapsed-request processing.
    await elapseTestPostProofDeadline(report.id)
    await setPostClearanceStatus(postId, 'rejected', await getModerationSystemUserId())
    await updateClearanceStatus(postId, 'rejected', admin.id, 'staff_or_user')
    await updateClearanceStatus(postId, 'rejected', admin.id, 'staff_or_user')
    await expect(expirePostProofRequest(postId, report.id)).resolves.toBe(false)
    await expect(getModerationReportById(report.id, { primary: true })).resolves.toMatchObject({
      status: 'pending',
    })
    const initialAppeal = await authorRequest
      .post('/api/v1/appeals')
      .send({
        target_type: 'removal',
        target_id: postId,
        post_removal_kind: 'platform',
        appeal_reason: 'I believe my post was removed in error.',
      })
      .expect(201)
    await deliverModerationAppealForTest(admin.id, initialAppeal.body.appeal.id)
    await request
      .post(`/api/v1/appeals/${initialAppeal.body.appeal.id}/resolution`)
      .send({ action: 'accept' })
      .expect(200)
    const failure = await withPostgresQueryFailureForTest('/* setPostClearanceStatus */', () =>
      expirePostProofRequest(postId, report.id).catch((err: unknown) => err),
    )
    expect(failure.result).toBe(failure.error)
    await expect(getModerationReportById(report.id, { primary: true })).resolves.toMatchObject({
      status: 'pending',
    })
    await expect(expirePostProofRequest(postId, report.id)).resolves.toBe(true)
    await expect(getPostByAny(postId, { readOnly: false })).resolves.toMatchObject({
      clearance_status: 'rejected',
      deleted_at: null,
    })
    await expect(getModerationReportById(report.id, { primary: true })).resolves.toMatchObject({
      status: 'actioned',
    })
    const notificationPage = await listNotifications(author.id, { readOnly: false })
    const notifications = Object.values(notificationPage.notifications)
    expect(notifications.map(notification => notification.kind)).toContain('post_proof_requested')
    expect(notifications.filter(notification => notification.kind === 'post_removed')).toHaveLength(
      2,
    )
    const markdown = 'I updated my post after the proof deadline passed.'
    await authorRequest.patch(`/api/v1/posts/${postId}`).send({ markdown }).expect(200)
    await setPostModerationComplete(postId, false)
    await setPostSpamDetectionComplete(postId, false)
    await checkPostClearance(postId)
    await expect(getPostByAny(postId, { readOnly: false })).resolves.toMatchObject({
      clearance_status: 'rejected',
      markdown,
    })
    await authorRequest
      .post('/api/v1/appeals')
      .send({
        target_type: 'removal',
        target_id: postId,
        post_removal_kind: 'platform',
        appeal_reason: 'I believe my post was removed in error.',
      })
      .expect(201)
  })
})
