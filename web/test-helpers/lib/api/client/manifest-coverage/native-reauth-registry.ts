import { nativeRequestHeaders } from './non-web-auth-and-fediverse-registry'
import { endpoint, type ManifestEndpoint } from './endpoint-registry'

const syntheticAssertion = {
  clientExtensionResults: {},
  id: 'dm91Y2hhLXN5bnRoZXRpYy1wYXNza2V5LWNyZWRlbnRpYWw',
  rawId: 'dm91Y2hhLXN5bnRoZXRpYy1wYXNza2V5LWNyZWRlbnRpYWw',
  response: {
    authenticatorData: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ',
    clientDataJSON:
      'eyJ0eXBlIjoid2ViYXV0aG4uZ2V0IiwiY2hhbGxlbmdlIjoiUWtKQ1FrSkNRa0pDUWtKQ1FrSkNRa0pDUWtKQ1FrSkNRa0pDUWtKQ1FrSSIsIm9yaWdpbiI6Imh0dHBzOi8vdm91Y2hhLmFpIn0',
    signature:
      'AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAg',
  },
  type: 'public-key',
}

const attempt = { login_attempt_id: '00000000-0000-7000-8000-000000000731' }
const mfaVerification = {
  method: 'POST',
  path: '/api/v1/auth/mfa/passkeys/authentication/verification',
  requestHeaders: nativeRequestHeaders,
  requestBody: { ...attempt, response: syntheticAssertion },
}

export const nativeReAuthEndpointRegistry = {
  'native.auth.mfa.passkeys.options': {
    method: 'POST',
    path: '/api/v1/auth/mfa/passkeys/authentication/options',
    requestHeaders: nativeRequestHeaders,
    requestBody: attempt,
  },
  'native.auth.mfa.passkeys.verified': mfaVerification,
  'native.auth.mfa.passkeys.rejected': mfaVerification,
  'native.auth.mfa.passkeys.expired': mfaVerification,
  'native.auth.totp.list': { method: 'GET', path: '/api/v1/auth/totp' },
  'native.auth.passkeys.list': { method: 'GET', path: '/api/v1/auth/passkeys' },
  'native.auth.passkeys.registration.options': {
    method: 'POST',
    path: '/api/v1/auth/passkeys/registration/options',
    requestBody: {},
  },
  'native.auth.passkeys.registration.verify': {
    method: 'POST',
    path: '/api/v1/auth/passkeys/registration/verify',
    requestBody: {
      name: 'Device',
      re_auth_token: 'fixture-registration-proof',
      response: {
        clientExtensionResults: {},
        id: 'c3ludGhldGljLW5ldy1jcmVkZW50aWFs',
        rawId: 'c3ludGhldGljLW5ldy1jcmVkZW50aWFs',
        response: {
          attestationObject: 'Zml4dHVyZS1hdHRlc3RhdGlvbg',
          clientDataJSON:
            'eyJ0eXBlIjoid2ViYXV0aG4uY3JlYXRlIiwiY2hhbGxlbmdlIjoiUWtKQ1FrSkNRa0pDUWtKQ1FrSkNRa0pDUWtKQ1FrSkNRa0pDUWtKQ1FrSSIsIm9yaWdpbiI6Imh0dHBzOi8vdm91Y2hhLmFpIn0',
          transports: ['internal'],
        },
        type: 'public-key',
      },
    },
  },
  'native.auth.totp.setup': {
    method: 'POST',
    path: '/api/v1/auth/totp',
    requestBody: { name: 'Fixture', re_auth_token: 'fixture-setup-proof' },
  },
  'native.auth.totp.verify': {
    method: 'POST',
    path: '/api/v1/auth/totp/setup/verification',
    requestBody: {
      authenticator_id: '70000000-0000-7000-8000-000000001045',
      code: '123456',
      re_auth_token: 'fixture-verification-proof',
    },
  },
  'native.auth.totp.remove': {
    method: 'DELETE',
    path: '/api/v1/auth/totp/70000000-0000-7000-8000-000000001045',
    requestBody: { re_auth_token: 'fixture-removal-proof' },
  },
  'native.auth.passkeys.remove': {
    method: 'DELETE',
    path: '/api/v1/auth/passkeys/70000000-0000-7000-8000-000000001046',
    requestBody: { re_auth_token: 'fixture-removal-proof' },
  },
  'native.auth.totp.remove.staff': {
    method: 'DELETE',
    path: '/api/v1/auth/totp/70000000-0000-7000-8000-000000001045',
    requestBody: { re_auth_token: 'fixture-removal-proof' },
  },
  'native.auth.totp.remove.refused': {
    method: 'DELETE',
    path: '/api/v1/auth/totp/70000000-0000-7000-8000-000000001045',
    requestBody: { re_auth_token: 'fixture-removal-proof' },
  },
  'native.auth.re-auth.methods.default': endpoint('/api/v1/auth/re-auth/methods'),
  'native.auth.re-auth.email.tokens': {
    method: 'POST',
    path: '/api/v1/auth/mfa/re-auth/email/tokens',
  },
  'native.auth.re-auth.email.tokens.recently-sent': {
    method: 'POST',
    path: '/api/v1/auth/mfa/re-auth/email/tokens',
  },
  'native.auth.re-auth.email.verification': {
    method: 'POST',
    path: '/api/v1/auth/mfa/re-auth/email/verification',
    requestBody: { code: 'ABCDEFGHJK' },
  },
  'native.auth.re-auth.totp.verification': {
    method: 'POST',
    path: '/api/v1/auth/mfa/re-auth/totp/verification',
    requestBody: { code: '123456' },
  },
  'native.auth.re-auth.passkeys.options': {
    method: 'POST',
    path: '/api/v1/auth/re-auth/passkeys/options',
    requestBody: { passkey_id: '00000000-0000-7000-8000-000000000741' },
  },
  'native.auth.re-auth.passkeys.verification': {
    method: 'POST',
    path: '/api/v1/auth/re-auth/passkeys/verification',
    requestBody: {
      flow_id: '00000000-0000-7000-8000-000000000742',
      passkey_id: '00000000-0000-7000-8000-000000000741',
      response: syntheticAssertion,
    },
  },
  'native.auth.re-auth.providers.challenge.google': {
    method: 'POST',
    path: '/api/v1/auth/re-auth/providers/google/challenges',
  },
  'native.auth.re-auth.providers.verification.google': {
    method: 'POST',
    path: '/api/v1/auth/re-auth/providers/google/verification',
    requestBody: {
      credential: 'fixture-provider-credential',
      flow_id: '00000000-0000-7000-8000-000000000742',
    },
  },
  'native.auth.re-auth.providers.authorization.github': {
    method: 'POST',
    path: '/api/v1/auth/re-auth/providers/github/authorizations',
    requestBody: {
      callback_mode: 'native',
      completion_proof_challenge: 'ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ',
    },
  },
  'native.auth.re-auth.providers.proof.github': {
    method: 'POST',
    path: '/api/v1/auth/re-auth/providers/github/proofs',
    requestBody: { flow_id: '00000000-0000-7000-8000-000000000742' },
  },
  'native.auth.session.refresh.rotated': {
    method: 'PATCH',
    path: '/api/v1/session',
    requestHeaders: {
      'Content-Type': 'application/json',
      'x-voucha-app-version': 'test',
      'x-voucha-client': 'dotnet',
      'x-voucha-platform': 'windows',
    },
    requestBody: { dt: 'fixture-previous-device-jwt', st: 'fixture-previous-session-jwt' },
  },
  'native.bot-challenge.required': {
    method: 'POST',
    path: '/api/v1/rss-feed-items/00000000-0000-7000-8000-000000000743/shares',
  },
} satisfies Record<string, ManifestEndpoint>
