import {
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { describe, expect, it } from 'vitest'

describe('GET /api/v1/communities?visibility=public', () => {
  it('leaves out the private communities of a member', async () => {
    const random = createRandomString(8)
    const user = await createTestUser()
    const member = await createTestUser()
    const seed = (visibility: 'public' | 'private') =>
      insertTestCommunity({
        createdById: user.id,
        name: `${random} ${visibility}`,
        slug: `${random}-${visibility}`,
        visibility,
      })
    const [open, closed] = await Promise.all([seed('public'), seed('private')])
    await insertTestCommunityMember({ communityId: closed.id, userId: member.id })
    const request = createRequest()
    await request.authenticateAs(member)
    const list = async (query: string) => {
      const { body } = await request.get(`/api/v1/communities?q=${random}${query}`).expect(200)
      return body.results.map((row: { id: string }) => row.id)
    }

    expect(await list('')).toEqual([closed.id, open.id])
    expect(await list('&visibility=public')).toEqual([open.id])
    await request.get('/api/v1/communities?visibility=private').expect(422)
  })
})
