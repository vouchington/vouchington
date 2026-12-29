import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createRandomString,
  insertTestCommunity,
  insertTestCommunityBan,
} from '@voucha/test-helpers'

describe('community directory active bans', () => {
  it('returns only the viewer’s active bans for the requested communities', async () => {
    const [owner, visitor, other] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const term = createRandomString(10)
    const make = (name: string) =>
      insertTestCommunity({
        createdById: owner.id,
        name,
        slug: name.toLowerCase(),
        visibility: 'public',
      })
    const [active, expired, foreign, hidden] = await Promise.all([
      make(`active-${term}`),
      make(`expired-${term}`),
      make(`other-${term}`),
      make(`outside-${createRandomString(10)}`),
    ])
    const ban = (communityId: string, userId: string, expiresAt?: Date) =>
      insertTestCommunityBan({ communityId, userId, bannedById: owner.id, expiresAt })
    await ban(active.id, visitor.id)
    await ban(expired.id, visitor.id, new Date(0))
    await ban(hidden.id, visitor.id)
    await ban(foreign.id, other.id)
    const request = createRequest()
    const url = `/api/v1/communities?q=${term}`
    const anonymous = await request.get(url).expect(200)
    expect(anonymous.body.active_ban_community_ids).toBeUndefined()
    await request.authenticateAs(visitor)
    const response = await request.get(url).expect(200)
    expect(response.body.active_ban_community_ids).toEqual([active.id])
    expect(response.body.communities).toHaveProperty(expired.id)
    expect(response.body.communities).toHaveProperty(foreign.id)
  })
})
