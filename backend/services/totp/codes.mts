import * as OTPAuth from 'otpauth'

export function createTotp(secret: OTPAuth.Secret, label?: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: 'Vouchington',
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  })
}

/**
 * Returns the time step a code belongs to, allowing one step of clock drift either way, or null.
 * Setup and verification both store this step, and a stored step or an earlier one is never
 * accepted again.
 */
export function matchTotpTimeStep(secretBase32: string, code: string, now: number): number | null {
  const totp = createTotp(OTPAuth.Secret.fromBase32(secretBase32))
  const delta = totp.validate({ token: code, window: 1, timestamp: now })
  return delta === null ? null : Math.floor(now / (totp.period * 1000)) + delta
}
