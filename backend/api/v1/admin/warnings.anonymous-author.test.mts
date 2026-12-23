import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestModerationReport,
  insertTestPost,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createModerationAppeal } from '@services/moderation-appeals/create'
import { parseCreateModerationAppealInput } from '@services/moderation-appeals/parse'
import type { PrivateUser } from '@services/users/types'

describe('admin warnings: what links a warning to a report', () => {
  let admin: PrivateUser
  let moderator: PrivateUser
  let reporter: PrivateUser

  beforeAll(async () => {
    ;[admin, moderator, reporter] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser(),
    ])
  })

  async function reportedPost(isAnonymous: boolean) {
    const author = await createTestUser()
    const postId = await insertTestPost({
      createdById: author.id,
      slug: `warn-link-${crypto.randomUUID()}`,
      title: 'Reported post',
      markdown: 'Reported content',
      isAnonymous,
    })
    const reportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: postId,
    })
    return { author, reportId }
  }

  async function as(user: PrivateUser) {
    const request = createRequest()
    await request.authenticateAs(user)
    return request
  }

  async function warn(user: PrivateUser, body: Record<string, unknown>) {
    const request = await as(user)
    return request.post('/api/v1/admin/warnings').send({ reason: 'Broke a rule', ...body })
  }

  describe.each([
    ['an anonymous post', true],
    ['a named post', false],
  ])('for a report on %s', (_label, isAnonymous) => {
    it('gives a platform moderator nothing that names the author', async () => {
      const { author, reportId } = await reportedPost(isAnonymous)
      const issued = await warn(moderator, { reportId })
      expect(issued.status).toBe(201)
      expect(issued.body.warning).toMatchObject({ user_id: null, case_id: null, report_id: null })
      expect(JSON.stringify(issued.body)).not.toContain(author.id)

      const listed = await (
        await as(moderator)
      )
        .get('/api/v1/admin/warnings')
        .query({ userId: author.id })
        .expect(200)
      expect(listed.body.warnings).toMatchObject([{ user_id: author.id, report_id: null }])
      expect(JSON.stringify(listed.body)).not.toContain(reportId)

      const input = parseCreateModerationAppealInput({
        target_type: 'warning',
        target_id: issued.body.warning.id,
        appeal_reason: 'Please review',
      })
      const { appeal } = await createModerationAppeal(author, WEB_PROVENANCE, input)
      const url = `/api/v1/appeals/${appeal.id}`
      const staff = await as(moderator)
      const detail = await staff.get(url).expect(200)
      const primary = await staff.get(`${url}?consistency=primary`).expect(200)
      const drafted = await staff.patch(url).send({ public_response: 'Reviewed' }).expect(200)
      expect([detail, primary, drafted].map(res => res.body.appeal.case_id)).toEqual(
        Array(3).fill(null),
      )
      const full = await (await as(admin)).get(url).expect(200)
      expect(full.body.appeal.case_id).toEqual(expect.any(String))
    })

    it('shows an administrator the whole warning', async () => {
      const { author, reportId } = await reportedPost(isAnonymous)
      const expected = { user_id: author.id, report_id: reportId }
      const issued = await warn(admin, { reportId })
      expect(issued.status).toBe(201)
      expect(issued.body.warning).toMatchObject({ ...expected, case_id: expect.any(String) })
      const listed = await (
        await as(admin)
      )
        .get('/api/v1/admin/warnings')
        .query({ userId: author.id })
        .expect(200)
      expect(listed.body.warnings).toMatchObject([expected])
    })

    it('answers a right and a wrong guess at the author alike', async () => {
      const { author, reportId } = await reportedPost(isAnonymous)
      const right = await warn(moderator, { reportId, userId: author.id })
      const wrong = await warn(moderator, { reportId, userId: reporter.id })
      expect([right.status, right.body]).toEqual([wrong.status, wrong.body])
      expect(right.status).toBe(422)
    })
  })

  it('keeps the warned user and case on a warning issued by user ID', async () => {
    const target = await createTestUser()
    const issued = await warn(moderator, { userId: target.id })
    expect(issued.status).toBe(201)
    expect(issued.body.warning).toMatchObject({
      user_id: target.id,
      case_id: expect.any(String),
      report_id: null,
    })
  })
})
