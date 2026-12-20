import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createSystemAgent } from './create.mts'

describe('createSystemAgent', () => {
  it('rejects a moderator agent owned by an ordinary member', async () => {
    const member = await createTestUser()
    await expect(createSystemAgent(member.id, 'moderator', member.id)).rejects.toMatchObject({
      code: '23514',
      message: 'Agents require a system account',
    })
  })
})
