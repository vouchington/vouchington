import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestModerationReport,
  insertTestPost,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { expectStaffAppealContract } from '../../../../test-helpers/staff-appeal-contract.mts'
import { createModerationAppeal } from '@services/moderation-appeals/create'
import { parseCreateModerationAppealInput } from '@services/moderation-appeals/parse'
import type { PrivateUser } from '@services/users/types'

type AppealBody = {
  id: string
  appellant_user_id: string | null
  appellant?: { id: string } | null
  staff_context?: { appellant: { id: string } | null }
}

describe('moderation appeals: appellant of a warning', () => {
  let admin: PrivateUser
  let moderator: PrivateUser
  let reporter: PrivateUser
  let communityId: string

  beforeAll(async () => {
    ;[admin, moderator, reporter] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser(),
    ])
    communityId = (await insertTestCommunity({ createdById: reporter.id })).id
  })

  async function as(user: PrivateUser) {
    const request = createRequest()
    await request.authenticateAs(user)
    return request
  }

  async function reportOnPost(authorId: string, isAnonymous: boolean) {
    const postId = await insertTestPost({
      createdById: authorId,
      communityId,
      slug: `warn-appeal-${crypto.randomUUID()}`,
      title: 'Reported post',
      markdown: 'Reported content',
      isAnonymous,
    })
    return insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: postId,
      communityId,
    })
  }

  /** `from` is the anonymity of the reported post, or null for a warning by user ID. */
  async function appealWarning(appellant: PrivateUser, from: boolean | null) {
    const link =
      from === null
        ? { userId: appellant.id }
        : { reportId: await reportOnPost(appellant.id, from) }
    const issued = await (
      await as(moderator)
    )
      .post('/api/v1/admin/warnings')
      .send({ ...link, communityId, reason: 'Broke a rule' })
      .expect(201)
    const input = parseCreateModerationAppealInput({
      target_type: 'warning',
      target_id: issued.body.warning.id,
      appeal_reason: 'Please review',
    })
    const { appeal } = await createModerationAppeal(appellant, WEB_PROVENANCE, input)
    return appeal.id
  }

  /** Every staff response that carries the appeal, as the appellant ids it names. */
  async function staffReads(viewer: PrivateUser, appealId: string, action: string) {
    const request = await as(viewer)
    const url = `/api/v1/appeals/${appealId}`
    const detail = await request.get(url).expect(200)
    const primary = await request.get(`${url}?consistency=primary`).expect(200)
    const list = await request.get('/api/v1/appeals?limit=100').expect(200)
    const drafted = await request.patch(url).send({ public_response: 'Reviewed' }).expect(200)
    const approved = await request
      .post(`${url}/approval`)
      .send({ public_response: 'Reviewed' })
      .expect(200)
    const delivered = await request.post(`${url}/delivery`).expect(200)
    const resolved = await request.post(`${url}/resolution`).send({ action }).expect(200)
    const route = '/api/v1/appeals/:id'
    expectStaffAppealContract('GET', '/api/v1/appeals', list.body)
    expectStaffAppealContract('GET', route, detail.body)
    expectStaffAppealContract('PATCH', route, drafted.body)
    expectStaffAppealContract('POST', `${route}/approval`, approved.body)
    expectStaffAppealContract('POST', `${route}/delivery`, delivered.body)
    expectStaffAppealContract('POST', `${route}/resolution`, resolved.body)
    const row: AppealBody = list.body.appeals.find((appeal: AppealBody) => appeal.id === appealId)
    const reads: AppealBody[] = [detail, primary, drafted, approved, delivered, resolved].map(
      response => response.body.appeal,
    )
    const text = JSON.stringify([row, ...reads])
    expect(text).not.toContain('warning_from_report')
    return {
      text,
      appellants: [
        row.appellant_user_id,
        row.appellant?.id ?? row.appellant,
        ...reads.flatMap(appeal => [
          appeal.appellant_user_id,
          appeal.staff_context!.appellant?.id ?? appeal.staff_context!.appellant,
        ]),
      ],
    }
  }

  describe.each([
    ['an anonymous post', true, 'deny'],
    ['a named post', false, 'accept'],
  ])('from a report on %s', (_label, isAnonymous, action) => {
    it('hides who appealed from a platform moderator in every staff response', async () => {
      const author = await createTestUser()
      const appealId = await appealWarning(author, isAnonymous)
      const { text, appellants } = await staffReads(moderator, appealId, action)
      expect(appellants).toEqual(Array(14).fill(null))
      expect(text).not.toContain(author.id)
      expect(text).not.toContain(author.username)

      const modlog = await (
        await as(moderator)
      )
        .get(`/api/v1/communities/${communityId}/modlog?limit=100`)
        .expect(200)
      expect(JSON.stringify(modlog.body)).toContain(appealId)
      expect(JSON.stringify(modlog.body)).not.toContain(author.id)
    })

    it('shows who appealed to an administrator', async () => {
      const author = await createTestUser()
      const appealId = await appealWarning(author, isAnonymous)
      const { appellants } = await staffReads(admin, appealId, action)
      expect(appellants).toEqual(Array(14).fill(author.id))
    })

    it('still lets the appellant read their own appeal', async () => {
      const author = await createTestUser()
      const appealId = await appealWarning(author, isAnonymous)
      const request = await as(author)
      await request.get(`/api/v1/appeals/${appealId}`).expect(200)
      const list = await request.get('/api/v1/appeals').expect(200)
      expect(list.body.appeals).toMatchObject([{ id: appealId }])

      const staffAppellant = await createTestUser({ extraRoles: ['moderator'] })
      const ownId = await appealWarning(staffAppellant, isAnonymous)
      const own = await staffReads(staffAppellant, ownId, action)
      expect(own.appellants).toEqual(Array(14).fill(staffAppellant.id))
    })
  })

  it('leaves an appeal over a warning by user ID unchanged', async () => {
    const target = await createTestUser()
    const appealId = await appealWarning(target, null)
    const { appellants } = await staffReads(moderator, appealId, 'deny')
    expect(appellants).toEqual(Array(14).fill(target.id))
  })
})
