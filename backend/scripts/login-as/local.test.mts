import { stat, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createTestUserDirect, insertTestPasskey } from '@voucha/test-helpers'
import { verifyTotpCode } from '@services/totp'
import { getUserMfaStatus } from '@services/mfa'
import { runLocal } from './local.mts'
import { enrollStaff } from '../seeds/login-as.mts'
import { currentCode } from './staff.mts'

describe('local login-as', () => {
  it.each([
    { NODE_ENV: 'production', ENVIRONMENT: 'development' },
    { NODE_ENV: 'staging', ENVIRONMENT: 'development' },
    { ENVIRONMENT: 'production' },
    { ENVIRONMENT: 'staging' },
    { LOGIN_AS_NODE_ENV: 'production' },
    { LOGIN_AS_ENVIRONMENT: 'staging' },
    { DATABASE_URL: '' },
    { DATABASE_URL: 'postgres://remote.example/db' },
    { DATABASE_URL: 'postgres://localhost/db?host=remote.example' },
    { READ_DATABASE_URL: 'postgres://remote.example/db' },
    {
      DATABASE_HOST: 'remote.example',
      DATABASE_NAME: 'db',
      DATABASE_USER: 'qa',
      DATABASE_PASSWORD: 'fixture',
    },
  ])('refuses before starting any persona writes with %o', async overrides => {
    const writePersonas = vi.fn<() => Promise<void>>()
    await expect(
      runLocal({ DATABASE_URL: 'postgres://localhost/db', ...overrides }, writePersonas),
    ).rejects.toThrow(Error)
    expect(writePersonas).not.toHaveBeenCalled()
  })

  it('enrolls once and supplies a working code immediately', async ({ onTestFinished }) => {
    const dir = await mkdtemp(join(tmpdir(), 'login-as-'))
    onTestFinished(() => rm(dir, { recursive: true, force: true }))
    const user = await createTestUserDirect()
    const id = await enrollStaff(user.id, dir)
    if (!id) throw new Error('Expected local enrollment')
    expect(await enrollStaff(user.id, dir)).toBe(id)
    expect((await getUserMfaStatus(user.id)).totpCount).toBe(1)
    expect((await stat(join(dir, id))).mode & 0o777).toBe(0o600)
    expect(await verifyTotpCode(user.id, await currentCode(id, dir))).toEqual({
      authenticatorId: id,
    })
  })

  it('leaves a passkey alone', async () => {
    const user = await createTestUserDirect()
    await insertTestPasskey(user.id, user.id)
    expect(await enrollStaff(user.id)).toBeUndefined()
    expect(await getUserMfaStatus(user.id)).toMatchObject({ passkeysCount: 1, totpCount: 0 })
  })
})
