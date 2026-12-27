import { pageInfo, timestamp } from './data.mts'
import type { ApiFixtureCase } from './types.mts'

const account = {
  auth: 'fixture-user',
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  pending: true,
  status: 200,
  migratedFrom: ['backend/api/v1/sessions-authentication/auth-totp.test.mts'],
} satisfies Partial<ApiFixtureCase>
const authenticator = {
  id: '70000000-0000-7000-8000-000000001045',
  name: 'Fixture',
  created_at: timestamp,
}
const passkey = {
  id: '70000000-0000-7000-8000-000000001046',
  name: 'Device',
  created_at: timestamp,
  device_type: 'multiDevice',
  is_backed_up: true,
  last_used_at: null,
}
const totp = '/api/v1/auth/totp'
const passkeys = '/api/v1/auth/passkeys'
const verify = '/api/v1/auth/totp/setup/verification'
const removal = {
  ...account,
  method: 'DELETE',
  path: `${totp}/${authenticator.id}`,
  route: { routeTemplate: '/api/v1/auth/totp/:id', pathParams: { id: authenticator.id } },
  requestBody: { re_auth_token: 'fixture-removal-proof' },
  migratedFrom: [
    'backend/api/v1/sessions-authentication/__tests__/account-change-error-codes.test.mts',
  ],
} satisfies Partial<ApiFixtureCase>

// Synthetic setup data. Only the initial setup reply includes the enrollment key.
const secret = 'A'.repeat(32)
export const nativeSignInMethodCases: ApiFixtureCase[] = [
  {
    ...account,
    id: 'native.auth.totp.list',
    method: 'GET',
    path: totp,
    route: { routeTemplate: totp },
    body: { results: [authenticator], page_info: pageInfo },
  },
  {
    ...account,
    id: 'native.auth.passkeys.list',
    method: 'GET',
    path: passkeys,
    route: { routeTemplate: passkeys },
    body: { results: [passkey], page_info: pageInfo },
    migratedFrom: [
      'backend/api/v1/sessions-authentication/__tests__/auth-passkeys-pagination.test.mts',
    ],
  },
  {
    ...account,
    id: 'native.auth.totp.setup',
    method: 'POST',
    path: totp,
    route: { routeTemplate: totp },
    requestBody: { name: authenticator.name, re_auth_token: 'fixture-setup-proof' },
    body: {
      authenticator,
      secret,
      uri: `otpauth://totp/Vouchington:Fixture?issuer=Vouchington&secret=${secret}&algorithm=SHA1&digits=6&period=30`,
    },
  },
  {
    ...account,
    id: 'native.auth.totp.verify',
    method: 'POST',
    path: verify,
    route: { routeTemplate: verify },
    requestBody: {
      authenticator_id: authenticator.id,
      code: '123456',
      re_auth_token: 'fixture-verification-proof',
    },
    body: { authenticator },
  },
  { ...removal, id: 'native.auth.totp.remove', status: 204, body: null },
  {
    ...removal,
    id: 'native.auth.passkeys.remove',
    status: 204,
    body: null,
    path: `${passkeys}/${passkey.id}`,
    route: { routeTemplate: '/api/v1/auth/passkeys/:id', pathParams: { id: passkey.id } },
    migratedFrom: ['backend/api/v1/sessions-authentication/__tests__/auth-passkeys.test.mts'],
  },
  {
    ...removal,
    id: 'native.auth.totp.remove.staff',
    auth: 'fixture-admin',
    status: 403,
    backendResponseContractKey: 'DELETE:/api/v1/auth/totp/:id#staff',
    body: {
      code: 'STAFF_MFA_REQUIRED',
      message: 'Administrators and moderators must keep an MFA method',
    },
  },
  {
    ...removal,
    id: 'native.auth.totp.remove.refused',
    status: 403,
    backendResponseContractKey: 'DELETE:/api/v1/auth/totp/:id#refused',
    body: { code: 'MFA_REAUTH_REQUIRED', message: 'Fresh authentication required' },
  },
]
