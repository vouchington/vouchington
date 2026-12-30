import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { registerTestImageStorageObject } from '@voucha/test-helpers/entities/images-insert'
import {
  imageStorageObjectExists,
  startHeldImageStorageAttach,
  waitForRetireStorageLockWait,
} from '@voucha/test-helpers/entities/image-storage-fixtures'
import { retireImageStorageObjectIfUnused } from '../storage-objects.mts'

describe('shared image storage lock interleaving', () => {
  it('blocks retirement while an attach transaction holds FOR NO KEY UPDATE until commit', async () => {
    const user = await createTestUser()
    const sha256 = randomBytes(32)
    // Pre-commit the storage row so the concurrent retire transaction sees it and contends on its lock.
    await registerTestImageStorageObject(sha256)

    const held = startHeldImageStorageAttach(user.id, sha256)
    const { s3Key } = await held.attached

    let retireSettled = false
    const retirePromise = retireImageStorageObjectIfUnused(s3Key).then(result => {
      retireSettled = true
      return result
    })

    // Observe the Postgres lock wait (or early settlement if the lock is missing).
    const observed = await Promise.race([
      waitForRetireStorageLockWait().then(waited => ({ waited })),
      retirePromise.then(() => ({ waited: false })),
    ])
    expect(observed.waited).toBe(true)
    expect(retireSettled).toBe(false)

    held.release()
    await held.done

    const retired = await retirePromise
    expect(retired.retired).toBe(false)
    await expect(imageStorageObjectExists({ s3Key })).resolves.toBe(true)
  })
})
