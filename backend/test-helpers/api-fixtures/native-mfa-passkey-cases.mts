import { syntheticOptions, syntheticAssertion } from './synthetic-passkey.mts'
import { nativeJsonHeaders } from './native-session-mcp-cases.mts'
import type { ApiFixtureCase } from './types.mts'

const path = '/api/v1/auth/mfa/passkeys/authentication'
const attempt = { login_attempt_id: '00000000-0000-7000-8000-000000000731' }
const session = {
  did: '00000000-0000-7000-8000-000000000732',
  sid: '00000000-0000-7000-8000-000000000733',
  uid: '00000000-0000-7000-8000-000000000701',
}
const common = {
  method: 'POST',
  auth: 'none',
  requestHeaders: nativeJsonHeaders,
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  pending: true,
  migratedFrom: [
    'backend/api/v1/sessions-authentication/__tests__/auth-mfa.passkeys-reauth.test.mts',
  ],
} satisfies Partial<ApiFixtureCase>
const verification = {
  ...common,
  path: `${path}/verification`,
  route: { routeTemplate: `${path}/verification` },
  requestBody: { ...attempt, response: syntheticAssertion },
}

export const nativeMfaPasskeyCases: ApiFixtureCase[] = [
  {
    ...common,
    id: 'native.auth.mfa.passkeys.options',
    path: `${path}/options`,
    route: { routeTemplate: `${path}/options` },
    requestBody: attempt,
    status: 200,
    body: { options: syntheticOptions },
  },
  {
    ...verification,
    id: 'native.auth.mfa.passkeys.verified',
    status: 200,
    body: {
      user: { id: session.uid },
      dt: { token: 'fixture-device-jwt', payload: { did: session.did } },
      st: { token: 'fixture-session-jwt', payload: session },
      session,
    },
  },
  {
    ...verification,
    id: 'native.auth.mfa.passkeys.rejected',
    backendResponseContractKey:
      'POST:/api/v1/auth/mfa/passkeys/authentication/verification#rejected',
    status: 401,
    body: { code: 'PASSKEY_VERIFICATION_FAILED', message: 'Passkey verification failed' },
  },
  {
    ...verification,
    id: 'native.auth.mfa.passkeys.expired',
    backendResponseContractKey:
      'POST:/api/v1/auth/mfa/passkeys/authentication/verification#expired',
    status: 401,
    body: { code: 'LOGIN_ATTEMPT_EXPIRED', message: 'Login attempt expired or invalid' },
  },
]
