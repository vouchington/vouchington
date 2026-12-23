import { describe, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { backgroundQueue } from '@voucha/test-helpers/shared-background-queue'
import assert from 'node:assert'
import { getPrivateUserByAny } from '../get.mts'
import { updateUserFields } from '../update-fields.mts'

describe('updateUserFields fediverse federation opt-in', () => {
  it('opts a user in to federation', async () => {
    const testUser = await createTestUser()
    await updateUserFields(testUser.id, { is_fediverse_federation_enabled: true })
    const updated = await getPrivateUserByAny(testUser.id)
    assert(updated)
    assert.strictEqual(updated.is_fediverse_federation_enabled, true)
  })

  it('opts a user back out of federation', async () => {
    const testUser = await createTestUser()
    await updateUserFields(testUser.id, { is_fediverse_federation_enabled: true })
    await updateUserFields(testUser.id, { is_fediverse_federation_enabled: false })
    const updated = await getPrivateUserByAny(testUser.id)
    assert(updated)
    assert.strictEqual(updated.is_fediverse_federation_enabled, false)
  })

  it('checks the published posts once when the opt-in is saved twice', async () => {
    const testUser = await createTestUser()
    await updateUserFields(testUser.id, { is_fediverse_federation_enabled: true })
    await updateUserFields(testUser.id, { is_fediverse_federation_enabled: true })
    const jobs = await readAllQueueJobs(backgroundQueue)
    const returns = jobs.filter(job => {
      const data = job.data as { kind?: string; userId?: string }
      return data.kind === 'return' && data.userId === testUser.id
    })
    assert.strictEqual(returns.length, 1)
  })

  it('rejects a non-boolean value', async () => {
    const testUser = await createTestUser()
    await assert.rejects(
      () =>
        updateUserFields(testUser.id, {
          is_fediverse_federation_enabled: 'yes' as unknown as Parameters<
            typeof updateUserFields
          >[1]['is_fediverse_federation_enabled'],
        }),
      (err: Error & { status?: number }) => {
        assert.strictEqual(err.status, 422)
        return true
      },
    )
  })
})
