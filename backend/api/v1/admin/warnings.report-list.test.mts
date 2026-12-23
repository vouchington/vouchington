import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestModerationReport,
  insertTestPost,
} from '@voucha/test-helpers'
import { listIssuedUserWarnings } from '@services/user-warnings'
import type { PrivateUser } from '@services/users/types'

type Page = {
  warnings: { id: string; reason: string; report_id: string | null }[]
  page_info: { has_next_page: boolean; end_cursor: string | null }
}

describe('admin warnings list: warnings that came from a report', () => {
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

  async function warn(user: PrivateUser, body: Record<string, unknown>) {
    const request = createRequest()
    await request.authenticateAs(user)
    const res = await request.post('/api/v1/admin/warnings').send(body).expect(201)
    return res.body.warning.id as string
  }

  async function list(viewer: PrivateUser, query: Record<string, string | number>) {
    const request = createRequest()
    await request.authenticateAs(viewer)
    const res = await request.get('/api/v1/admin/warnings').query(query).expect(200)
    return res.body as Page
  }

  async function reportOnPost(authorId: string, isAnonymous: boolean) {
    const postId = await insertTestPost({
      createdById: authorId,
      slug: `warn-list-${crypto.randomUUID()}`,
      title: 'Reported post',
      markdown: 'Reported content',
      isAnonymous,
    })
    return insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: postId,
    })
  }

  it.each([
    ['an anonymous post', true],
    ['a named post', false],
  ])(
    'does not let a platform moderator recognise their warning on %s',
    async (_label, isAnonymous) => {
      const [author, other] = await Promise.all([createTestUser(), createTestUser()])
      const reportId = await reportOnPost(author.id, isAnonymous)
      const reason = `Distinctive ${crypto.randomUUID()}`
      const warningId = await warn(moderator, { reportId, reason, publicMessage: reason })

      const [authorList, otherList] = await Promise.all(
        [author, other].map(user => list(moderator, { userId: user.id })),
      )
      expect(authorList).toEqual(otherList)
      expect(authorList!.warnings).toEqual([])

      const full = await list(admin, { userId: author.id })
      expect(full.warnings).toMatchObject([{ id: warningId, reason, report_id: reportId }])
    },
  )

  it('leaves report warnings out when no viewer is given', async () => {
    const target = await createTestUser()
    const reportId = await reportOnPost(target.id, false)
    await warn(admin, { reportId, reason: 'Broke a rule' })
    expect((await listIssuedUserWarnings({ userId: target.id })).warnings).toEqual([])
  })

  it('pages as if report warnings did not exist, except for administrators', async () => {
    const target = await createTestUser()
    const ids: string[] = []
    // Oldest first: report, by user ID, report, by user ID, report.
    for (const fromReport of [true, false, true, false, true]) {
      const body = fromReport
        ? { reportId: await reportOnPost(target.id, false) }
        : { userId: target.id }
      ids.push(await warn(admin, { ...body, reason: 'Broke a rule' }))
    }

    async function pages(viewer: PrivateUser) {
      const seen: [string[], boolean][] = []
      let after: string | null = null
      do {
        const query: Record<string, string | number> = { userId: target.id, limit: 1 }
        if (after) query.after = after
        const page: Page = await list(viewer, query)
        seen.push([page.warnings.map(w => w.id), page.page_info.has_next_page])
        after = page.page_info.end_cursor
      } while (after)
      return seen
    }

    expect(await pages(moderator)).toEqual([
      [[ids[3]], true],
      [[ids[1]], false],
    ])
    expect(await pages(admin)).toEqual(ids.toReversed().map((id, i) => [[id], i < 4]))
  })
})
