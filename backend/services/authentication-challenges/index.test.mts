import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'
import {
  addAuthenticationChallenge,
  consumeAuthenticationChallenge,
  putAuthenticationChallenge,
  readAuthenticationChallenge,
} from './index.mts'

const newKey = () => `test-challenge:${randomUUID()}`

describe('authentication challenges', () => {
  it('uses up a challenge once', async () => {
    const key = newKey()
    await putAuthenticationChallenge(key, 'issued', 60)
    await expect(readAuthenticationChallenge(key)).resolves.toBe('issued')
    const uses = await Promise.all([
      consumeAuthenticationChallenge(key),
      consumeAuthenticationChallenge(key),
    ])
    expect(uses.filter(value => value === 'issued')).toHaveLength(1)
    expect(uses.filter(value => value === null)).toHaveLength(1)
    await expect(readAuthenticationChallenge(key)).resolves.toBeNull()
  })

  it('refuses an expired challenge that retention has not deleted yet', async () => {
    const key = newKey()
    await putAuthenticationChallenge(key, 'issued', -1)
    await expect(readAuthenticationChallenge(key)).resolves.toBeNull()
    await expect(consumeAuthenticationChallenge(key)).resolves.toBeNull()
  })

  it('finds nothing for a key PostgreSQL cannot store', async () => {
    await expect(readAuthenticationChallenge(`${newKey()}\0`)).resolves.toBeNull()
    await expect(consumeAuthenticationChallenge(`${newKey()}\0`)).resolves.toBeNull()
  })

  it('replaces an earlier challenge with put, and keeps it with add', async () => {
    const key = newKey()
    await putAuthenticationChallenge(key, 'first', 60)
    await putAuthenticationChallenge(key, 'second', 60)
    await expect(addAuthenticationChallenge(key, 'third', 60)).resolves.toBe(false)
    await expect(consumeAuthenticationChallenge(key)).resolves.toBe('second')
    await expect(addAuthenticationChallenge(key, 'third', 60)).resolves.toBe(true)
  })

  it('keeps the challenge when the change it protects rolls back', async () => {
    const key = newKey()
    await putAuthenticationChallenge(key, 'issued', 60)
    {
      await using query = await beginTransaction()
      await expect(consumeAuthenticationChallenge(key, { query })).resolves.toBe('issued')
      await expect(consumeAuthenticationChallenge(key, { query })).resolves.toBeNull()
    }
    await expect(consumeAuthenticationChallenge(key)).resolves.toBe('issued')
  })
})
