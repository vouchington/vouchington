import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { countDynamicConfigAuditRows, createTestUser } from '@voucha/test-helpers'
import { registerStaffRequestContractTests } from '../../../test-helpers/staff-request-contract-matrix.mts'

const URL = '/api/v1/dynamic-config/namespaces/feature-flags'

describe('PATCH /api/v1/dynamic-config/namespaces/:namespace request contract', () => {
  registerStaffRequestContractTests([
    ['missing expected', 'patch', URL, { config: { memberships: true } }],
    ['missing config', 'patch', URL, { expected: {} }],
    ['null config', 'patch', URL, { config: null, expected: {} }],
    ['array config', 'patch', URL, { config: [], expected: {} }],
    ['scalar config', 'patch', URL, { config: 'on', expected: {} }],
    ['unknown key', 'patch', URL, { config: {}, expected: {}, extra: 1 }],
  ])

  it('writes no audit row for a malformed body and keeps the semantic 400', async () => {
    const admin = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(admin)
    const before = await countDynamicConfigAuditRows('feature-flags')

    await request.patch(URL).send({ config: 'on', expected: {} }).expect(422)
    await request.patch(URL).send({ config: {}, expected: {}, extra: 1 }).expect(422)
    await request
      .patch(URL)
      .send({ config: { memberships: 'yes' }, expected: { memberships: false } })
      .expect(400)

    await request
      .patch(URL)
      .send({ config: { memberships: true }, expected: { fediverse: false } })
      .expect(400)
    expect(await countDynamicConfigAuditRows('feature-flags')).toBe(before)
  })

  it('keeps the role and namespace lookups ahead of the body contract', async () => {
    const admin = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(admin)

    await request.patch('/api/v1/dynamic-config/namespaces/no-such-namespace').send({}).expect(404)
  })
})
