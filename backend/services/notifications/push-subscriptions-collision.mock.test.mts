import { createHash as actualCreateHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { CONFLICT } from '@modules/on-error/error-codes'
import { createTestUserDirect, getTestWebPushEndpointOwnerByDigest } from '@voucha/test-helpers'

const { ownedEndpoint, otherEndpoint } = vi.hoisted(() => ({
  ownedEndpoint: `https://push.example.test/${crypto.randomUUID()}`,
  otherEndpoint: `https://push.example.test/${crypto.randomUUID()}`,
}))

vi.mock(import('node:crypto'), async importActual => {
  const actual = await importActual()
  const createHash: typeof actual.createHash = (algorithm, options) => {
    const hash = actual.createHash(algorithm, options)
    if (algorithm === 'sha256') {
      // Only the second endpoint shares the owner's digest. PostgreSQL uses
      // the same hash API to give BEGIN and ROLLBACK distinct statement names.
      const update = hash.update
      hash.update = (...args: [string | NodeJS.ArrayBufferView, BufferEncoding?]) => {
        return Reflect.apply(update, hash, args[0] === otherEndpoint ? [ownedEndpoint] : args)
      }
    }
    return hash
  }
  return {
    ...actual,
    createHash,
    default: { ...actual.default, createHash },
  }
})

import { upsertWebPushSubscription } from './push-subscriptions.mts'

describe('web push endpoint digest collision', () => {
  it('rejects the conflicting claim and rolls back without changing the owner', async () => {
    const user = await createTestUserDirect()
    const digest = actualCreateHash('sha256').update(ownedEndpoint).digest('hex')
    const subscription = await upsertWebPushSubscription(input(user!.id, ownedEndpoint))

    await expect(upsertWebPushSubscription(input(user!.id, otherEndpoint))).rejects.toMatchObject({
      status: 409,
      code: CONFLICT,
    })
    await expect(getTestWebPushEndpointOwnerByDigest(digest)).resolves.toEqual({
      endpoint: ownedEndpoint,
      subscription_id: subscription.id,
    })
  })
})

function input(userId: string, endpoint: string) {
  return { userId, endpoint, p256dh: 'a'.repeat(32), auth: 'b'.repeat(16) }
}
