# Authentication Overview reference

[Back to Authentication Overview](auth-overview.md)

## Login Flows

### Auth Endpoint Change Checklist

When adding or changing an auth/session endpoint:

- Return generic failure messages for credential, OTP, OAuth, MFA, and passkey verification failures
  so the response does not reveal which identifier, credential, or factor was valid.

### Email OTP (production)

```mermaid
sequenceDiagram
  participant U as User
  participant W as Web login
  participant B as Backend auth API
  participant E as Email queue
  participant DB as Postgres

  U->>W: Enter email address
  W->>B: POST /api/v1/auth/email-address/tokens
  B->>DB: Store purpose-bound token hash
  B->>E: Enqueue raw OTP email
  U->>W: Open login link or enter OTP
  W->>B: POST /api/v1/auth/email-address/login
  B->>DB: Verify token and upsert user
  B-->>W: Set dt/st cookies with enriched claims
  W-->>U: Full-page navigation to /
```

Email sign-in codes are short lived, purpose bound, and replaced atomically when the user
requests another code. Reauthentication and email-address verification codes cannot sign in;
issuing one flow's code does not cancel a pending code for a different flow. Shared issuance
and verification quotas prevent reauthentication from creating an unrestricted alternate path.

A login link prefills the address and code and opens the verification step. The user must
submit the form deliberately; tab focus and visibility do not establish sign-in intent.
A code the user types or pastes is submitted as soon as it is complete, because entering it
shows that intent. Verification enriches the resulting session
and preserves its existing device chain when available.

### Verified email resolution

An OAuth account is valid even when its provider supplies no email address. Features that need a
verified address resolve one at send or action time in this order: the primary verified Vouchington
address, other verified Vouchington addresses, then verified provider addresses from Apple, Google,
LinkedIn, GitHub, Facebook, and Microsoft. X is excluded because its account data does not establish
a verified email address. Provider addresses remain provider-owned and are not copied into the
user's managed email-address list.

If no candidate exists, outbound user-targeted email jobs complete as a typed
`no_verified_email` skip instead of failing or reporting an operational error. Recurring schedulers
release their claim so a later run can try again after the user adds an address. One-time lifecycle
emails are not backfilled.

#### Disposable email blocking

An address already associated with a user may continue through login when its domain later stops
passing validation. The associated address is the durable evidence for that exception; a consumed
login code is temporary and is removed by retention.

### OAuth Providers

Web signs in with the provider SDK/popup flow (the Facebook JS SDK and the popup pages under
`web/app/auth/callback/<provider>`), the better web experience. The shared server-begun authorization
broker serves the native apps for Facebook, X, GitHub, LinkedIn, Microsoft, and Google, and can
optionally be switched on for web per provider, except Google, which always uses its own button on web. The per-provider, per-mode flags are an intentional
method switch, not a rollout to clean up. The provider and client mode are enabled independently through the default-off `oauth-authorization-broker`
DynamicConfig. Clients discover those capabilities from `GET /api/v1/auth/oauth/providers`, begin
with `POST /api/v1/auth/oauth/{provider}/authorizations`, and finish with
`POST /api/v1/auth/oauth/authorizations/{flowId}/complete`.

The public callback stores the provider code as authenticated ciphertext before it awaits an
ID-only queue enqueue. Provider-account persistence and the `completion_ready` transition commit in
one fenced transaction. X exchange must start within ten seconds of callback persistence so its
documented 30-second code lifetime still has a bounded 15-second provider-call budget. Facebook
and LinkedIn use confidential server exchange without provider RFC 7636; X, GitHub, Microsoft, and Google use S256 PKCE. Google broker exchange uses the server-held Google client secret while preserving the existing browser ID-token sign-in path. Its deployment must register the exact broker HTTPS callback and provide the server secret before enabling the provider; public client-ID readiness alone still suffices only for the existing web credential path. Google account identity is the stable UserInfo subject, never an email-only match. Native completion still requires its separate app-held proof. When the web broker is enabled, web opens a blank
popup synchronously, then navigates it to the server-generated provider URL. The callback popup
relays only flow ID and terminal outcome to its exact-origin opener. Web completion accepts the
secret only from a path-scoped HttpOnly cookie whose expiry is capped by the durable authorization.
The callback page retries transient completion failures, delivers a parsed terminal result, and
waits for its exact-origin opener to confirm receipt. Only then does it explicitly acknowledge that
result through the same credential-bound route. Acknowledgement consumes the durable
completion-token hash and clears the cookie; a popup crash before receipt remains replayable, while
a lost acknowledgement after receipt does not withhold the delivered result and the remaining
credentials expire with the authorization.
Native completion requires both the custom-scheme token and the app-held SHA-256 proof verifier.
For an MFA result, successful proof verification creates a fresh private UUIDv7 login-attempt
credential. The public callback flow ID is never reused for MFA verification, and the private
credential is disclosed only in the completion response.
The initiating device always remains strict, and the initiating session remains strict until the
authorization is completed. If the first authenticated response rotates the session but its body is
lost, the authorization's durable result retains the authenticated UUIDv7 device and session IDs so
concurrent completion requests and later replays converge on one device/session pair. A replay may
use that pair only when the completion credential and proof are still valid and its authenticated
user, device, and session match the authorization's durable result. Native clients
persist the pending verifier and callback token in platform-secure storage across process
recreation; a finalization failure remains retryable or cancellable without restarting the app.
If secure storage cannot clear a pending authorization or MFA result during cancellation, the
coordinator retains that authorization state, presents a recoverable failure, and permits the user
to retry cancellation instead of letting the platform UI handler fail. See the
[rollout runbook](../../operations/oauth-authorization-broker-rollout.md).

### Challenge and deployment boundaries

Browser challenges are scoped to their originating site and operation. The server derives the
trusted site from server configuration, while the browser and server share operation mapping;
native attestation keeps its own payload format. This prevents a successful challenge in another
context from satisfying the current operation.
