import { exclusions } from './mcp-write-exclusions-builder.mts'

const profile = (reason: string, routes: string[]) =>
  exclusions('sensitive-account', reason, routes)

const noTool = (reason: string, routes: string[]) => exclusions('recorded-no-tool', reason, routes)

export const accountExclusions = [
  ...exclusions(
    'auth-session',
    'Browser-managed device-key registration and refresh proof; the browser owns the key ceremony',
    ['POST /auth/device-bound-sessions', 'POST /auth/device-bound-sessions/refreshes'],
  ),
  ...exclusions(
    'auth-session',
    'Login, OAuth, MFA or session protocol; the caller has no token yet or is minting one',
    [
      'POST /auth/email-address/login',
      'POST /auth/email-address/tokens',
      'POST /auth/logout',
      'POST /auth/mfa/passkeys/authentication/options',
      'POST /auth/mfa/passkeys/authentication/verification',
      'POST /auth/mfa/re-auth/email/tokens',
      'POST /auth/mfa/re-auth/email/verification',
      'POST /auth/mfa/re-auth/totp/verification',
      'POST /auth/re-auth/passkeys/options',
      'POST /auth/re-auth/passkeys/verification',
      'POST /auth/re-auth/providers/:provider/authorizations',
      'POST /auth/re-auth/providers/:provider/proofs',
      'POST /auth/re-auth/providers/:provider/challenges',
      'POST /auth/re-auth/providers/:provider/verification',
      'POST /auth/mfa/totp/verification',
      'POST /auth/oauth/:provider/authorizations',
      'POST /auth/oauth/:provider/continue',
      'POST /auth/oauth/authorizations/:flowId/complete',
      'POST /auth/passkeys/authentication/options',
      'POST /auth/passkeys/authentication/verify',
      'POST /oauth/authorization-requests/:id/decisions',
      'PATCH /session',
      'DELETE /session',
      'POST /app-attestation/attest',
      'POST /app-attestation/challenge',
    ],
  ),
  ...exclusions(
    'auth-session',
    'First-party native OTP and session-to-MCP credential bootstrap; these authenticate the caller rather than perform a delegated MCP write',
    [
      'POST /auth/native/email-address/tokens',
      'POST /auth/native/email-address/login',
      'POST /oauth/native-session-tokens',
    ],
  ),
  ...exclusions(
    'auth-session',
    'OAuth authorization-server protocol endpoint at the host root',
    ['POST /register', 'POST /revoke', 'POST /token'],
    '',
  ),
  ...profile('Credentials and account recovery', [
    'POST /auth/bluesky/link',
    'POST /auth/bluesky/link-completions',
    'DELETE /auth/bluesky/link',
    'PUT /auth/oauth/:provider/connect',
    'DELETE /auth/oauth/:provider/connect',
    'PATCH /auth/passkeys/:id',
    'DELETE /auth/passkeys/:id',
    'POST /auth/passkeys/registration/options',
    'POST /auth/passkeys/registration/verify',
    'POST /auth/totp',
    'PATCH /auth/totp/:id',
    'DELETE /auth/totp/:id',
    'POST /auth/totp/setup/verification',
    'DELETE /auth/sessions/:id',
    'POST /auth/sessions/revocations',
    'POST /my/email-addresses',
    'PATCH /my/email-addresses/:email',
    'DELETE /my/email-addresses/:email',
    'POST /my/email-addresses/:email/verifications',
  ]),
  ...profile('They mint or revoke other credentials', [
    'POST /my/api-keys',
    'DELETE /my/api-keys/:id',
    'DELETE /my/eval-provider-keys/:keyId',
    'POST /my/api-keys/:id/rotate',
    'POST /my/oauth-apps',
    'PATCH /my/oauth-apps/:id',
    'DELETE /my/oauth-apps/:id',
    'POST /my/oauth-apps/:id/client-secrets',
    'DELETE /my/oauth-grants/:id',
  ]),
  ...profile('Destructive account deletion, not recoverable by the user', [
    'DELETE /users/:idOrSlug',
  ]),
  ...profile('Legal records the user must give through a first-party flow', [
    'POST /my/consents',
    'DELETE /my/consents/:type',
  ]),
  ...profile('Private evidence is selected or removed by the author from the post.', [
    'POST /posts/:postId/proof',
    'DELETE /posts/:postId/proof',
  ]),
  ...profile(
    'The experience composer requires an explicit opt-in to write to the report subject’s profile.',
    ['PUT /my/experience-profile-records/:postId'],
  ),
  ...profile('A member’s consent to share their financial profile is given in person', [
    'PUT /households/:id/financial-access',
    'DELETE /households/:id/financial-access',
  ]),
  ...profile('Confirms a first-party Stripe Checkout redirect', ['POST /my/checkout-confirmation']),
  ...profile('Proves who the user is, through a first-party flow', [
    'PATCH /my/identity-verification/display-preferences',
    'POST /my/identity-verification/checkout-sessions',
    'POST /my/identity-verification/session-url',
  ]),
  ...profile('Bound to one device', [
    'POST /my/notifications/push-subscriptions',
    'DELETE /my/notifications/push-subscriptions/:id',
  ]),
  ...profile('Presentation state of the web app', [
    'POST /my/aside-preferences',
    'DELETE /my/aside-preferences/:asideKey',
    'POST /my/landing-pages',
    'PATCH /my/landing-pages/:pageId',
    'DELETE /my/landing-pages/:pageId',
    'PUT /my/landing-pages/:pageId/items',
  ]),
  ...profile(
    'A full account export would hand one delegated credential every piece of account data, beyond any granted scope; users request it from account settings',
    ['POST /users/:idOrSlug/data-request'],
  ),
  ...exclusions(
    'billing',
    'Payment, plan or refund flow owned by the billing provider integration',
    [
      'POST /membership-purchase-intents',
      'POST /membership-verifications',
      'POST /memberships/billing-portal-sessions',
      'POST /memberships/microsoft-store/service-tickets',
      'POST /memberships/refunds',
      'POST /memberships/refund-operations/:operationId/resolution',
    ],
  ),
  ...exclusions(
    'webhook-or-infra',
    'Inbound provider webhook, federation inbox, MCP transport or unsubscribe-link endpoint',
    [
      'POST /memberships/apple-app-store/notifications',
      'POST /memberships/google-play/notifications',
      'POST /mcp',
      'DELETE /mcp',
      'POST /email-unsubscribe',
    ],
  ),
  ...exclusions('webhook-or-infra', 'ActivityPub federation inbox', ['POST /inbox'], '/ap'),
  ...exclusions(
    'stateless-or-telemetry',
    'Read-shaped or client telemetry call; it does not change user-owned content',
    [
      'POST /markdown/preview',
      'POST /posts/batch-dispute-annotations',
      'POST /attribution/referrer',
      'POST /events',
    ],
  ),
  ...exclusions(
    'stateless-or-telemetry',
    'Client playback telemetry for native and web players; MCP telemetry lives on the MCP requests (#3344)',
    ['PUT /podcast-episodes/:id/playback-position'],
  ),
  ...noTool(
    'Casting is request-bound (rate limit, contribution gating, quota) and has no policy for a token',
    ['PUT /entity-relations/:id/vote'],
  ),
  ...noTool('Invitations are not in scope; join_community covers public communities', [
    'POST /communities/:idOrSlug/invites',
    'POST /communities/invite-decisions',
    'POST /communities/invite-previews',
    'POST /communities/invite-redemptions',
  ]),
  ...noTool(
    'First-party AI chat transcript sync; external agents keep their own transcripts (#208)',
    [
      'POST /conversations',
      'POST /conversations/:conversationId/client-generated-chat',
      'PATCH /my/conversations/:conversationId',
      'DELETE /my/conversations/:conversationId',
    ],
  ),
  ...noTool(
    'Image upload is a binary transfer to a presigned storage URL that MCP clients cannot perform; web and native clients own image attachment',
    ['POST /images/upload-url', 'POST /images/:id/completions', 'PUT /posts/:idOrSlug/images'],
  ),
  ...noTool(
    'Fediverse instance creation is a niche directory contribution made from the web directory page',
    ['POST /fediverse/instances'],
  ),
]
