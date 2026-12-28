export function getTotpSecretPurpose(userId: string): string {
  return `totp-secret:${userId}`
}

export function readQaAdminTotpSecret(): string | undefined {
  const secret = process.env.QA_ADMIN_TOTP_SECRET?.trim()
  if (!secret) return undefined
  if (!/^[A-Z2-7]{32}$/.test(secret)) {
    throw new Error('QA_ADMIN_TOTP_SECRET must contain 32 uppercase Base32 characters')
  }
  return secret
}
