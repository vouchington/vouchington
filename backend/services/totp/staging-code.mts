import { readQaAdminTotpSecret } from '@modules/token-secrets/totp'
import { Secret } from 'otpauth'
import { createTotp } from './codes.mts'

function stagingAdminCode(args: readonly string[]): string {
  const secret = readQaAdminTotpSecret()
  if (args.length || !secret) {
    throw new Error('Expected QA_ADMIN_TOTP_SECRET in the environment (32 Base32 characters)')
  }
  return createTotp(Secret.fromBase32(secret)).generate()
}

console.log(stagingAdminCode(process.argv.slice(2)))
