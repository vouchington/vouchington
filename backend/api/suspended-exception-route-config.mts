/** Unsafe routes a suspended member may still call. */
export const SUSPENDED_EXCEPTION_ROUTES = [
  // Only null clears bypass vote admission. Text still requires standing and quota.
  'PATCH:/api/v1/my/url-vouches/:id/note',
  'POST:/api/v1/appeals',
  'DELETE:/api/v1/my/consents/:type',
  'DELETE:/api/v1/my/eval-provider-keys/:keyId',
  'DELETE:/api/v1/households/:id/financial-access',
  'DELETE:/api/v1/users/:idOrSlug',
  'POST:/api/v1/users/:idOrSlug/data-request',
  'POST:/api/v1/memberships/billing-portal-sessions',
  'POST:/api/v1/markdown/preview',
  // Confirming who they are lets a suspended member delete their account. Every other action that
  // spends the confirmation refuses them.
  'POST:/api/v1/auth/mfa/re-auth/email/tokens',
  'POST:/api/v1/auth/mfa/re-auth/email/verification',
  'POST:/api/v1/auth/mfa/re-auth/totp/verification',
  'POST:/api/v1/auth/re-auth/passkeys/options',
  'POST:/api/v1/auth/re-auth/passkeys/verification',
  'POST:/api/v1/auth/re-auth/providers/:provider/challenges',
  'POST:/api/v1/auth/re-auth/providers/:provider/verification',
  'POST:/api/v1/auth/re-auth/providers/:provider/authorizations',
  'POST:/api/v1/auth/re-auth/providers/:provider/proofs',
] as const
