# App Attest reference

[Back to App Attest](app-attestation.md)

## Two Ceremonies

App Attest has two distinct steps, backed by `backend/services/app-attestation/`. The ceremony
between the Swift client, Apple's attestation service, and the backend — including the Turnstile
bypass decision on the gated request — flows as follows:

```mermaid
sequenceDiagram
  participant C as Swift client
  participant Ap as Apple attestation service
  participant B as Backend

  Note over C,B: 1. Attestation (once per device key)
  C->>C: generateKey() -> keyId
  C->>B: POST /app-attestation/challenge (type=attestation)
  B-->>C: challengeId, challenge (PostgreSQL, short expiry)
  C->>Ap: attestKey(keyId, SHA256(challenge))
  Ap-->>C: attestation statement
  C->>B: POST /app-attestation/attest (keyId, attestation, challengeId)
  B->>B: verify statement, store key/did/publicKey, signCount=0
  B-->>C: re-mint dt/st (deviceClass=attested, extended session)

  Note over C,B: 2. Assertion (once per gated request)
  C->>B: POST /app-attestation/challenge (type=assertion)
  B-->>C: challengeId, challenge
  C->>C: generateAssertion(keyId, SHA256(challengeId:actionTag))
  C->>B: Gated request with x-app-attest-* headers
  alt headers present and bypass enabled
    B->>B: verifyAssertion(): consume challenge, check did and sign_count
    B-->>C: Turnstile bypassed, action proceeds
  else headers missing or bypass disabled
    B-->>C: Fall back to Turnstile challenge
  end
```

Note the attestation ceremony hashes the random `challenge` value; the assertion ceremony hashes
`"challengeId:actionTag"` instead, since only the assertion needs to be bound to a specific
gated action.

## Turnstile Bypass Decision Path

Only the bypass decision is gated by config. `POST /api/v1/app-attestation/challenge` and
`POST /api/v1/app-attestation/attest` are always reachable (anonymous, rate-limited) regardless of
the `enabled`/`require_attestation_for_bypass` flags, since a device needs to attest before an
operator turns the bypass on, and a successful `/attest` call always grants the extended session
regardless of those flags.

## Per-Request Signing

Every request from a device with `dc: 'attested'` carries four extra headers that prove the request
was originated by the specific device that holds the App Attest private key — a stolen bearer `dt`
cookie alone cannot forge them:

| Header                   | Contents                                                                |
| ------------------------ | ----------------------------------------------------------------------- |
| `x-app-attest-key-id`    | Base64 key ID of the App Attest key pair                                |
| `x-app-attest-assertion` | CBOR-encoded App Attest assertion (ECDSA signature + authenticatorData) |
| `x-app-attest-timestamp` | Unix epoch seconds, base-10 string                                      |
| `x-app-attest-nonce`     | ≥128-bit random string (single-use)                                     |

The assertion signs a **canonical request string** (passed _unhashed_ as `payload` to `node-app-attest`,
which SHA-256s it once internally):

```
VOUCHA-REQSIG-v1\n{METHOD}\n{PATH}\n{sha256(rawBody)}\n{timestamp}\n{nonce}
```

- `{METHOD}` is uppercase (`GET`, `POST`, …).
- `{PATH}` is the pathname only — no query string.
- `{sha256(rawBody)}` is lowercase hex SHA-256 of the raw request body bytes; bodyless requests use
  `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` (sha256 of empty string).

Replay defense uses three layers: (1) timestamp window ±300 s, (2) nonce recorded-on-first-use in
Valkey SET NX (600 s TTL — 2× the clock-skew window), (3) `did` binding (the stored key must
match the device's current `did`). Sign-count monotonicity is **disabled** in this path
(`signCountFloor: -1`) because concurrent in-flight requests arrive out of order; the sign count is
updated best-effort as a high-water mark for forensics only.

`request_signing_mode` in the `app-attestation-config` DynamicConfig namespace moves from `off`
through `observe` (verify and log) to `enforce` (reject).

`verifyAttestedRequestSignature()` runs automatically in `requireAuth` / `requireAuthAndRateLimit` /
`getOptionalAuthAndRateLimit` (via `backend/api/response-helpers.mts`) — no call-site changes needed
for existing routes. The required-auth helpers start verification only after their 401/403 checks
pass, so requests already known to be unauthenticated or forbidden do not pay the verification cost.
This is response-code-preserving and follows the cheap-rejection ordering used for
[CAPTCHA verification](captcha.md#order-of-checks). `getOptionalAuthAndRateLimit` intentionally starts verification
concurrently with authentication because it has no authentication/authorization rejection to defer
past and always consumes a route-rate-limit bucket. In `enforce` mode, all three helpers still apply
the route rate limit before they return the original 403 from a signature rejection.
`verifyCaptchaOrAttestation()` skips its challenge-path branch when per-request signing already
verified the request (no double sign-count bump).
