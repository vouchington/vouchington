import { describe, expect, it } from 'vitest'
import { createTestUser, softDeleteUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createClearScreenedForm } from '@voucha/test-helpers/services/copyright-notices/screened-form'
import { useCopyrightIntakeEnvironment } from '@voucha/test-helpers/services/copyright-notices/intake-environment'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import { useStaydownMatching } from '@voucha/test-helpers/services/copyright-notices/staydown-matching'
import { readCopyrightStaffQueueCursorBefore } from '@voucha/test-helpers/data-stores/psql/copyright-notice-reads'
import {
  insertTestImageForStaydownSha256,
  readImageSha256ForStaydownTest,
} from '@voucha/test-helpers/data-stores/psql/copyright-staydown'
import { recordCopyrightStaydownExactMatch } from '@services/copyright-notices/staydown-matches'
import { listCopyrightRepeatInfringerAccountsForNotice } from '../repeat-infringer-accounts.mts'
import { ALL_TOOLS } from '../../../mcp/registry/index.mts'

function tool(name: string) {
  const found = ALL_TOOLS.find(candidate => candidate.schema.name === name)
  if (!found) throw new Error(`Missing MCP tool: ${name}`)
  return found
}

describe('copyright actor deletion status', () => {
  useCopyrightIntakeEnvironment()
  useStaydownMatching()

  it('distinguishes named, unnamed active, and soft-deleted repeat-infringer accounts', async () => {
    const admin = await createTestUser({ extraRoles: ['administrator'] })
    const member = await createTestUser()
    const namedPoster = await createTestUser()
    const unnamedPoster = await createTestUser({ noUsername: true })
    const deletedPoster = await createTestUser()

    const cases = await Promise.all([
      createClearScreenedForm(1, { poster: namedPoster }),
      createClearScreenedForm(1, { poster: unnamedPoster }),
      createClearScreenedForm(1, { poster: deletedPoster }),
    ])
    const adminReq = createRequest()
    await adminReq.authenticateAs(admin)
    for (const entry of cases) {
      await adminReq
        .post(`/api/v1/copyright-form-intakes/${entry.notice.intake.id}/reviews`)
        .send({ is_accepted: true, rationale: 'The signed notice is complete.' })
        .expect(200)
    }
    await softDeleteUser(deletedPoster.id)

    const [namedNotice, unnamedNotice, deletedNotice] = cases.map(
      c => c.notice.intake.copyright_notice_id,
    )
    const memberReq = createRequest()
    await memberReq.authenticateAs(member)
    await memberReq
      .get(`/api/v1/copyright-notices/${namedNotice}/repeat-infringer-accounts`)
      .expect(403)

    const namedRows = await listCopyrightRepeatInfringerAccountsForNotice(admin, namedNotice!)
    expect(namedRows[0]).toMatchObject({
      account_user_id: namedPoster.id,
      account_username: namedPoster.username,
      account_is_deleted: false,
    })

    const unnamedRows = await listCopyrightRepeatInfringerAccountsForNotice(admin, unnamedNotice!)
    expect(unnamedRows[0]).toMatchObject({
      account_user_id: unnamedPoster.id,
      account_username: null,
      account_is_deleted: false,
    })

    const deletedRows = await listCopyrightRepeatInfringerAccountsForNotice(admin, deletedNotice!)
    expect(deletedRows[0]).toMatchObject({
      account_user_id: deletedPoster.id,
      account_username: null,
      account_is_deleted: true,
    })

    const mcpTool = tool('list_repeat_infringer_accounts')
    const mcpUnnamed = (await mcpTool.function(admin)({ id: unnamedNotice! })) as {
      copyright_repeat_infringer_accounts: Array<{
        account_user_id: string
        account_username: string | null
        account_is_deleted: boolean | null
      }>
    }
    expect(mcpUnnamed.copyright_repeat_infringer_accounts[0]).toMatchObject({
      account_user_id: unnamedPoster.id,
      account_username: null,
      account_is_deleted: false,
    })
    const mcpDeleted = (await mcpTool.function(admin)({ id: deletedNotice! })) as typeof mcpUnnamed
    expect(mcpDeleted.copyright_repeat_infringer_accounts[0]).toMatchObject({
      account_user_id: deletedPoster.id,
      account_username: null,
      account_is_deleted: true,
    })
  })

  it('distinguishes named, unnamed active, and soft-deleted staydown uploaders', async () => {
    const admin = await createTestUser({ extraRoles: ['administrator'] })
    const member = await createTestUser()
    const namedUploader = await createTestUser()
    const unnamedUploader = await createTestUser({ noUsername: true })
    const deletedUploader = await createTestUser()
    const poster = await createTestUser()
    const { notice } = await createClearScreenedForm(1, { poster })
    const noticeId = notice.intake.copyright_notice_id

    const adminReq = createRequest()
    await adminReq.authenticateAs(admin)
    await adminReq
      .post(`/api/v1/copyright-form-intakes/${notice.intake.id}/reviews`)
      .send({ is_accepted: true, rationale: 'The signed notice is complete.' })
      .expect(200)
    const aggregate = await getCopyrightNoticePrivateAggregate(noticeId)
    const sha = await readImageSha256ForStaydownTest(aggregate!.targets[0]!.image_id)
    const [namedCopy, unnamedCopy, deletedCopy] = await Promise.all([
      insertTestImageForStaydownSha256(namedUploader.id, sha),
      insertTestImageForStaydownSha256(unnamedUploader.id, sha),
      insertTestImageForStaydownSha256(deletedUploader.id, sha),
    ])
    await recordCopyrightStaydownExactMatch({ imageId: namedCopy })
    await recordCopyrightStaydownExactMatch({ imageId: unnamedCopy })
    await recordCopyrightStaydownExactMatch({ imageId: deletedCopy })
    await softDeleteUser(deletedUploader.id)

    const memberReq = createRequest()
    await memberReq.authenticateAs(member)
    await memberReq.get('/api/v1/copyright-notices/review-queue').expect(403)

    const after = await readCopyrightStaffQueueCursorBefore([noticeId])
    const res = await adminReq
      .get('/api/v1/copyright-notices/review-queue')
      .query({ after, limit: 100 })
      .expect(200)
    const staffCase = (
      res.body.copyright_notices as Array<{
        id: string
        staydown_matches: Array<{
          uploaded_by_id: string
          uploaded_by_username: string | null
          uploaded_by_is_deleted: boolean | null
        }>
      }>
    ).find(row => row.id === noticeId)
    expect(staffCase).toBeDefined()
    const byUploader = new Map(staffCase!.staydown_matches.map(m => [m.uploaded_by_id, m]))
    expect(byUploader.get(namedUploader.id)).toMatchObject({
      uploaded_by_username: namedUploader.username,
      uploaded_by_is_deleted: false,
    })
    expect(byUploader.get(unnamedUploader.id)).toMatchObject({
      uploaded_by_username: null,
      uploaded_by_is_deleted: false,
    })
    expect(byUploader.get(deletedUploader.id)).toMatchObject({
      uploaded_by_username: null,
      uploaded_by_is_deleted: true,
    })

    const queueTool = tool('list_copyright_review_queue')
    const queueResult = (await queueTool.function(admin)({ after, limit: 100 })) as {
      copyright_notices: Array<{
        id: string
        staydown_matches: Array<{
          uploaded_by_id: string
          uploaded_by_username: string | null
          uploaded_by_is_deleted: boolean | null
        }>
      }>
    }
    const mcpCase = queueResult.copyright_notices.find(row => row.id === noticeId)
    const mcpByUploader = new Map(mcpCase!.staydown_matches.map(m => [m.uploaded_by_id, m]))
    expect(mcpByUploader.get(unnamedUploader.id)).toMatchObject({
      uploaded_by_username: null,
      uploaded_by_is_deleted: false,
    })
    expect(mcpByUploader.get(deletedUploader.id)).toMatchObject({
      uploaded_by_username: null,
      uploaded_by_is_deleted: true,
    })
  })
})
