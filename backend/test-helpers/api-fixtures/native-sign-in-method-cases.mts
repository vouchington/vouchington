import { pageInfo, timestamp, user } from './data.mts'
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
const registration = `${passkeys}/registration`
const registrationChallenge = Buffer.alloc(32, 0x42).toString('base64url')
const credentialId = Buffer.from('synthetic-new-credential').toString('base64url')
const registrationCase = {
  ...account,
  method: 'POST',
  migratedFrom: ['backend/api/v1/sessions-authentication/__tests__/auth-passkeys.test.mts'],
} satisfies Partial<ApiFixtureCase>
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
    ...registrationCase,
    id: 'native.auth.passkeys.registration.options',
    path: `${registration}/options`,
    route: { routeTemplate: `${registration}/options` },
    requestBody: {},
    body: {
      options: {
        challenge: registrationChallenge,
        rp: { name: 'Vouchington', id: 'voucha.ai' },
        user: {
          id: Buffer.from(user.id).toString('base64url'),
          name: user.username,
          displayName: user.username,
        },
        pubKeyCredParams: [-8, -7, -257].map(alg => ({ alg, type: 'public-key' })),
        timeout: 60_000,
        excludeCredentials: [
          {
            type: 'public-key',
            id: Buffer.from('synthetic-existing-credential').toString('base64url'),
          },
        ],
        authenticatorSelection: {
          residentKey: 'preferred',
          requireResidentKey: false,
          userVerification: 'preferred',
        },
        attestation: 'none',
        extensions: { credProps: true },
      },
    },
  },
  {
    ...registrationCase,
    id: 'native.auth.passkeys.registration.verify',
    path: `${registration}/verify`,
    route: { routeTemplate: `${registration}/verify` },
    requestBody: {
      name: passkey.name,
      re_auth_token: 'fixture-registration-proof',
      response: {
        id: credentialId,
        rawId: credentialId,
        type: 'public-key',
        response: {
          clientDataJSON: Buffer.from(
            JSON.stringify({
              type: 'webauthn.create',
              challenge: registrationChallenge,
              origin: 'https://voucha.ai',
            }),
          ).toString('base64url'),
          // Opaque synthetic transport bytes. No authenticator ceremony occurred.
          attestationObject: Buffer.from('fixture-attestation').toString('base64url'),
          transports: ['internal'],
        },
        clientExtensionResults: {},
      },
    },
    body: { passkey },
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
