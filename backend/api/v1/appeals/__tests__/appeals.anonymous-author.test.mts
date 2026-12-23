import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertTestPost, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createModerationAppeal } from '@services/moderation-appeals/create'
import { parseCreateModerationAppealInput } from '@services/moderation-appeals/parse'
import { findSchemaViolation } from '@vouchington/mcp-server/schema'
import { adminAppealsReadTools } from '../../../../mcp/admin/appeals-reads.mts'
import { adminRouteOutputSchema } from '../../../../mcp/admin/output-schema.mts'
import { validateFixtureContracts } from '../../../../test-helpers/api-fixtures/fixture-contract-validation.mts'
import { backendResponseContracts } from '../../../../test-helpers/api-fixtures/response-contracts.mts'
import type { PrivateUser } from '@services/users/types'

type AppealBody = {
  id: string
  appellant_user_id: string | null
  appellant?: { id: string } | null
  staff_context?: { appellant: { id: string } | null }
}

/** Both published staff contracts: request-contracts.json and the fixture manifest. */
function expectStaffContract(method: 'GET' | 'PATCH' | 'POST', route: string, body: unknown) {
  const schema = adminRouteOutputSchema({ method, path: route }, 'staff')
  expect(findSchemaViolation(schema, body)).toBeNull()
  const backendResponseContractKey = `${method}:${route}#staff`
  validateFixtureContracts(
    [
      {
        id: backendResponseContractKey,
        method,
        route: { routeTemplate: route },
        status: 200,
        body,
        backendResponseContractKey,
      },
    ],
    { [backendResponseContractKey]: backendResponseContracts[backendResponseContractKey]! },
  )
}

describe('moderation appeals: appellant of a removed anonymous post', () => {
  let admin: PrivateUser
  let moderator: PrivateUser
  let author: PrivateUser

  beforeAll(async () => {
    ;[admin, moderator, author] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser(),
    ])
  })

  async function appealRemoval(appellant: PrivateUser, isAnonymous: boolean) {
    const postId = await insertTestPost({
      title: 'Removed post',
      slug: `anonymous-appeal-post-${crypto.randomUUID()}`,
      createdById: appellant.id,
      markdown: 'Removed content',
      clearanceStatus: 'rejected',
      isAnonymous,
    })
    const input = parseCreateModerationAppealInput({
      target_type: 'removal',
      target_id: postId,
      appeal_reason: 'Please review',
    })
    const { appeal } = await createModerationAppeal(appellant, WEB_PROVENANCE, input)
    return appeal.id
  }

  /** Every staff response that carries the appeal, as the appellant ids it names. */
  async function readAppellants(viewer: PrivateUser, appealId: string) {
    const request = createRequest()
    await request.authenticateAs(viewer)
    const url = `/api/v1/appeals/${appealId}`
    const detail = await request.get(url).expect(200)
    const primary = await request.get(`${url}?consistency=primary`).expect(200)
    const list = await request.get('/api/v1/appeals?limit=100').expect(200)
    const drafted = await request.patch(url).send({ public_response: 'Reviewed' }).expect(200)
    const approved = await request.post(`${url}/approval`).expect(200)
    const delivered = await request.post(`${url}/delivery`).expect(200)
    const resolved = await request.post(`${url}/resolution`).send({ action: 'deny' }).expect(200)
    const route = '/api/v1/appeals/:id'
    expectStaffContract('GET', '/api/v1/appeals', list.body)
    expectStaffContract('GET', route, detail.body)
    expectStaffContract('PATCH', route, drafted.body)
    expectStaffContract('POST', `${route}/approval`, approved.body)
    expectStaffContract('POST', `${route}/delivery`, delivered.body)
    expectStaffContract('POST', `${route}/resolution`, resolved.body)
    const row: AppealBody = list.body.appeals.find((appeal: AppealBody) => appeal.id === appealId)
    const reads: AppealBody[] = [detail, primary, drafted, approved, delivered, resolved].map(
      response => response.body.appeal,
    )
    expect(JSON.stringify([row, ...reads])).not.toContain('is_anonymous')
    return [
      row.appellant_user_id,
      row.appellant?.id ?? row.appellant,
      ...reads.flatMap(appeal => [
        appeal.appellant_user_id,
        appeal.staff_context!.appellant?.id ?? appeal.staff_context!.appellant,
      ]),
    ]
  }

  it('is hidden from platform moderators in every staff response', async () => {
    const appealId = await appealRemoval(author, true)
    expect(await readAppellants(moderator, appealId)).toEqual(Array(14).fill(null))
  })

  it('is shown to administrators, over REST and the admin agent tools', async () => {
    const appealId = await appealRemoval(author, true)
    const [list, get] = ['list_moderation_appeals', 'get_moderation_appeal'].map(name =>
      adminAppealsReadTools.find(tool => tool.schema.name === name)!,
    )
    const listed = await list!.function(admin)({ limit: 100 } as never)
    const read = await get!.function(admin)({ id: appealId } as never)
    expect(JSON.stringify([listed, read])).toContain(author.id)
    expect(JSON.stringify([listed, read])).not.toContain('is_anonymous')
    expect(await readAppellants(admin, appealId)).toEqual(Array(14).fill(author.id))
  })

  it('leaves an appeal over a named post unchanged', async () => {
    const appealId = await appealRemoval(author, false)
    expect(await readAppellants(moderator, appealId)).toEqual(Array(14).fill(author.id))
  })

  it('is shown to a moderator who is the appellant', async () => {
    const appealId = await appealRemoval(moderator, true)
    expect(await readAppellants(moderator, appealId)).toEqual(Array(14).fill(moderator.id))
  })
})
