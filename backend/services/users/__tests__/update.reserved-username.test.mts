import { randomInt } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { updateUsername } from '../../my/identity.mts'
import { getPrivateUserByAny } from '../get.mts'
import { updateUserFields } from '../update-fields.mts'

const WORDS = ['admin', 'help', 'mod', 'root', 'staff', 'support', 'system', 'voucha']

/** A reserved name no other test run holds, because the test database is shared. */
const uniqueReservedUsername = () =>
  Array.from({ length: 7 }, () => WORDS[randomInt(WORDS.length)])
    .join('-')
    .slice(0, 50)

describe('reserved usernames', () => {
  it('rejects a reserved name and keeps the old one', async () => {
    const user = await createTestUser()

    await expect(updateUserFields(user.id, { username: 'moderator' })).rejects.toMatchObject({
      status: 422,
      code: 'USERNAME_RESERVED',
    })
    expect(await getPrivateUserByAny(user.id)).toMatchObject({ username: user.username })
  })

  it('lets an account that already holds a reserved name change its case', async () => {
    const username = uniqueReservedUsername()
    const user = await createTestUser({ username })

    await updateUserFields(user.id, { username: username.toUpperCase() })
    expect(await getPrivateUserByAny(user.id)).toMatchObject({ username: username.toUpperCase() })
    await updateUsername(user.id, username)
    expect(await getPrivateUserByAny(user.id)).toMatchObject({ username })
  })
})
