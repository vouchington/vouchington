import { readQaAdminTotpSecret } from '@modules/token-secrets/totp'
import { Secret } from 'otpauth'
import { createTotp } from './codes.mts'

const secret = readQaAdminTotpSecret()
if (process.argv.length !== 2 || !secret) {
  throw new Error('Expected QA_ADMIN_TOTP_SECRET in the environment (32 Base32 characters)')
}
console.log(createTotp(Secret.fromBase32(secret)).generate())
