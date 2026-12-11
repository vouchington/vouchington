import { describe, expect, it, onTestFinished } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  createTestMembership,
  createTestUser,
  insertTestPost,
  insertTestVerifiedIdentity,
  setUserVerificationFields,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createModerationReport } from '@services/moderation-reports/create'
import { postProofDeadlineConfig } from '@services/posts/proof-deadline-config'

describe('proof deadlines', () => {
  it('exposes staff settings and enforces the configured minimum', async () => {
    const [author, reporter, moderator] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
    ])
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
    const postId = await insertTestPost({
      createdById: author.id,
      postType: 'discussion',
      title: 'Proof',
      markdown: 'Proof',
      slug: `proof-deadline-${nonce}`,
    })
    const { report } = await createModerationReport(reporter.id, WEB_PROVENANCE, {
      entityType: 'post',
      entityId: postId,
      reason: 'proof',
      note: null,
    })
    const staff = createRequest()
    const member = createRequest()
    await Promise.all([staff.authenticateAs(moderator), member.authenticateAs(author)])
    await member.get('/api/v1/reports/proof-deadline-settings').expect(403)
    await staff
      .get('/api/v1/reports/proof-deadline-settings')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toEqual({ defaultHours: 168, minimumHours: 72 })
      })
    const path = `/api/v1/reports/${report.id}/proof-request`
    await staff
      .post(path)
      .send({ deadline: new Date(Date.now() + 71 * 3_600_000).toISOString() })
      .expect(422)
    onTestFinished(
      overrideDynamicConfigFieldsForTest(postProofDeadlineConfig, {
        default_hours: 3,
        minimum_hours: 1,
      }),
    )
    await staff
      .get('/api/v1/reports/proof-deadline-settings')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toEqual({ defaultHours: 3, minimumHours: 1 })
      })
    await staff
      .post(path)
      .send({ deadline: new Date(Date.now() + 2 * 3_600_000).toISOString() })
      .expect(204)
  })
})
