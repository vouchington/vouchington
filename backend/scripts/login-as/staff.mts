import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import { createTotp } from '@services/totp/codes'
import { Secret } from 'otpauth'
import { validate } from 'uuid'

export const directory = resolve(import.meta.dirname, '../../../.local/login-as')

export async function currentCode(id: string, dir = directory): Promise<string> {
  if (!validate(id)) throw new Error('Expected a local authenticator ID.')
  const encrypted = await readFile(resolve(dir, id), 'utf8')
  return createTotp(Secret.fromBase32(decryptSecret(encrypted, `login-as:${id}`))).generate()
}

export async function storeAuthenticator(id: string, secret: string, dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await writeFile(resolve(dir, id), encryptSecret(secret, `login-as:${id}`), {
    flag: 'wx',
    mode: 0o600,
  })
}
