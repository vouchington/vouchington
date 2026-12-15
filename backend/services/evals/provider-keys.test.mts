import { randomBytes } from 'node:crypto'
import { storedEvalKey } from '../../test-helpers/data-stores/psql/eval-keys.mts'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, it, expect, onTestFinished, vi } from 'vitest'
import { moderatorEvalsConfig } from './moderator-evals-config.mts'
import {
  savePersonalKey,
  listPersonalKeys,
  removePersonalKey,
  resolvePersonalKey,
} from './provider-keys.mts'

describe('personal eval keys', () => {
  it('binds ciphertext to the owner and provider and rewraps on first use after rotation', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    const env = 'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS'
    const first = `FIRST:base64url:${randomBytes(32).toString('base64url')}`
    const second = `SECOND:base64url:${randomBytes(32).toString('base64url')}`
    vi.stubEnv(env, first)
    const { id } = await createTestUser()
    const other = await createTestUser()
    const key = randomBytes(32).toString('hex')
    await expect(
      savePersonalKey(id, 'openai', key, async () => {
        throw new Error(key)
      }),
    ).rejects.toMatchObject({ status: 503, message: 'Provider validation unavailable' })
    const validate = vi.fn<() => Promise<boolean>>(async () => true)
    const saved = await savePersonalKey(id, 'openai', key, validate)
    expect(validate).toHaveBeenCalledTimes(1)
    expect(saved).toStrictEqual({
      id: expect.any(String),
      last_four: key.slice(-4),
      provider: 'openai',
    })
    expect(await listPersonalKeys(id)).toStrictEqual([saved])
    const stored = () => storedEvalKey(saved.id)
    const before = await stored()
    expect(before.ciphertext.toString()).not.toContain(key)
    await expect(resolvePersonalKey(other.id, saved.id, 'openai')).rejects.toMatchObject({
      status: 403,
    })
    await expect(resolvePersonalKey(id, saved.id, 'gemini')).rejects.toMatchObject({ status: 403 })
    vi.stubEnv(env, [second, first].join(','))
    expect(await resolvePersonalKey(id, saved.id, 'openai')).toBe(key)
    const after = await stored()
    expect(after.kek_id).toBe('SECOND')
    expect(after.ciphertext).not.toEqual(before.ciphertext)
    vi.stubEnv(env, second)
    expect(await resolvePersonalKey(id, saved.id, 'openai')).toBe(key)
    await removePersonalKey(id, saved.id)
    await expect(resolvePersonalKey(id, saved.id, 'openai')).rejects.toMatchObject({ status: 403 })
  })
})
