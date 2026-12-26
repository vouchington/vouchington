import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { updateUsername } from '../../my/identity.mts'
import { getPrivateUserByAny } from '../get.mts'
import { updateUserFields } from '../update-fields.mts'

describe('reserved usernames', () => {
  it.each([
    ['updateUserFields', (id: string) => updateUserFields(id, { username: 'moderator' })],
    ['updateUsername', (id: string) => updateUsername(id, 'moderator')],
  ])('%s rejects a reserved name and keeps the old one', async (_name, rename) => {
    const user = await createTestUser()

    await expect(rename(user.id)).rejects.toMatchObject({ status: 422, code: 'USERNAME_RESERVED' })
    expect(await getPrivateUserByAny(user.id)).toMatchObject({ username: user.username })
  })
})
