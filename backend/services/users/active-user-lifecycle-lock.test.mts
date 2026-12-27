import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { beginTransaction, createTestUser, softDeleteUser } from '@voucha/test-helpers'
import { withAbortedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-aborted-transaction'
import { lockActiveUserLifecyclesForMutation } from './active-user-lifecycle-lock.mts'

describe('lockActiveUserLifecyclesForMutation', () => {
  it('reports a user deleted before the lock as not found', async () => {
    const [active, deleted] = await Promise.all([createTestUser(), createTestUser()])
    await softDeleteUser(deleted.id)

    await using query = await beginTransaction()
    await expect(lockActiveUserLifecyclesForMutation(query, [active.id])).resolves.toBeUndefined()
    await expect(
      lockActiveUserLifecyclesForMutation(query, [active.id, deleted.id]),
    ).rejects.toMatchObject({ status: 401 })
  })

  it('reports a user that does not exist as not found', async () => {
    await using query = await beginTransaction()
    await expect(lockActiveUserLifecyclesForMutation(query, [randomUUID()])).rejects.toMatchObject({
      status: 401,
    })
  })

  it('preserves an unrelated database failure', async () => {
    const user = await createTestUser()
    await expect(
      withAbortedPostgresTransactionForTest(({ query }) =>
        lockActiveUserLifecyclesForMutation(query, [user.id]),
      ),
    ).rejects.toMatchObject({ code: '25P02' })
  })
})
