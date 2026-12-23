import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, createTestUserDirect } from '@voucha/test-helpers'
import { createTestAccountChangeProof } from '@voucha/test-helpers/account-change'
import { createTestApiKey } from '@voucha/test-helpers/api-keys'
import { authenticateMcpBearer, COMMUNITY_MODERATION_MCP_SERVER_CONFIG } from '@services/mcp-tools'
import { addUserRole } from '@services/users/roles-permissions'

const STAFF_ROUTE = '/api/v1/posts/review-queue'

describe('site moderators need two-factor sign-in', () => {
  it('refuses a moderator route until the session has a verified second factor', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const request = createRequest()

    await request.authenticateAsRaw(moderator)
    await request.get(STAFF_ROUTE).expect(403)
    const unverified = await request.get('/api/v1/auth/me').expect(200)
    expect(unverified.body.user.roles).not.toContain('moderator')
    expect(unverified.body.user.staff_mfa_required).toBe(true)

    await request.authenticateAsMfa(moderator)
    await request.get(STAFF_ROUTE).expect(200)
    const verified = await request.get('/api/v1/auth/me').expect(200)
    expect(verified.body.user.roles).toContain('moderator')
    expect(verified.body.user.staff_mfa_required).toBeUndefined()
  })

  it('leaves an ordinary member unaffected', async () => {
    const member = await createTestUser()
    const request = createRequest()
    await request.authenticateAsRaw(member)

    const me = await request.get('/api/v1/auth/me').expect(200)
    expect(me.body.user.staff_mfa_required).toBeUndefined()
    await request.get(STAFF_ROUTE).expect(403)
  })

  it('keeps the last factor of a moderator', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const request = createRequest()
    await request.authenticateAsMfa(moderator)
    const listed = await request.get('/api/v1/auth/totp').expect(200)
    const factors = listed.body.results as { id: string }[]
    expect(factors).toHaveLength(1)
    const proof = await createTestAccountChangeProof(moderator.id, request)

    const response = await request
      .delete(`/api/v1/auth/totp/${factors[0].id}`)
      .send({ re_auth_token: proof })
      .expect(403)

    expect(response.body.code).toBe('STAFF_MFA_REQUIRED')
  })

  it('gives a moderator API key no site moderator authority', async () => {
    const moderator = await createTestUser({ extraRoles: ['moderator'] })
    const { rawKey } = await createTestApiKey(moderator.id, 'mcp', 'Moderator key', [
      'community-moderation:read',
    ])

    const authentication = await authenticateMcpBearer(
      `Bearer ${rawKey}`,
      COMMUNITY_MODERATION_MCP_SERVER_CONFIG,
    )

    expect(authentication.status).toBe('authenticated')
    expect(authentication.status === 'authenticated' && authentication.owner.roles).not.toContain(
      'moderator',
    )
  })

  it('grants the moderator role only to an account with a second factor', async () => {
    const member = await createTestUserDirect()

    await expect(addUserRole(member.id, 'moderator')).rejects.toThrow(
      'This role requires two-factor sign-in',
    )
  })
})
