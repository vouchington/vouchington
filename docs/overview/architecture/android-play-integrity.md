# Android Play Integrity proposal

**Decision for review.** Keep [Turnstile](captcha.md) on every Android action that requires it
today. Collect Play Integrity as an optional signal, initially for observation only. A positive
verdict cannot authorize an action. A missing or negative verdict alone cannot block it. This
proposal adds no endpoint, changes no session lifetime and enables no collection.

[Native issue 79](https://github.com/vouchington/vouchington-clients/issues/79) tracks agreement
between the clients and Vouchington. Replacing the challenge in
[issue 370](https://github.com/vouchington/vouchington-clients/issues/370) remains a separate decision.

## Where the signal applies

Start with Android email code requests. The [email token handler](../../../backend/api/v1/sessions-authentication/auth-email-addresses.mts)
uses the same challenge action for the regular and native routes. Bind a Play attempt to the
specific route as well as the action. Keep the existing rate limit, honeypot and
`verifyCaptchaOrAttestation` checks ahead of session recovery and email issuance. Never pass a Play
token to that verifier as a Turnstile response or an [Apple assertion](app-attestation.md).

For a later signed-in pilot, allow only explicitly listed mutations that already require a
challenge. The existing authorization, challenge, idempotency and session checks still decide
whether to commit. A Play observation cannot complete OTP, MFA or fresh identity confirmation,
set the attested-device claim, or satisfy a request signature.

## Proposed exchange

1. Vouchington advertises availability per environment and action only after verifier configuration
   and provider access are ready. Without that capability the client skips Play entirely. A client
   platform header or SDK availability cannot establish a verdict.
2. The producer issues a rate-limited, short-lived, single-use random attempt. It records the
   expiry, origin, method, route, challenge action and intended operation on the server. Before
   authentication, tie the attempt to the pending login and intended address. After authentication,
   tie it to the member, current session and target resource. A new attempt supersedes the old one
   for that operation. Return only an opaque handle and a binding value to the app.
3. Use Google's [standard request](https://developer.android.com/google/play/integrity/standard).
   The producer supplies the request hash derived from its random challenge and stores the expected
   value. The client passes that value unchanged to the SDK. Keep the email address, OTP, cookies,
   account identifiers and request body out of provider-visible inputs. No classic nonce exchange
   is needed.
4. The app can submit the handle and opaque token for observation while the original challenge
   proceeds. If the attempt is ready, attach its handle to the original request. The server checks
   the actual operation against its stored context and associates the handle with at most one
   operation. If the handle is absent or invalid, ignore the observation and preserve all normal
   checks. Do not wait for Play before submitting Turnstile. The backend atomically claims a
   matching live attempt before asking Google to decode the token. Check the returned request hash,
   timestamp within the issued window, package name, allowed build version and Play signing
   certificate against trusted configuration. Reject evidence used in a different context. Only
   count a match for an operation the server can correlate with that same attempt.
5. Record the [verdict](https://developer.android.com/google/play/integrity/verdicts) as positive
   only for a recognized release app, a licensed installation and a device meeting device
   integrity. Keep unevaluated checks distinct from an evaluated negative result. Debug or
   provider test responses must never count as production evidence. Consume each attempt at most
   once even if requests race. Expire the binding and any unmatched observations together.

Keep observation independent of business side effects. A duplicate, delayed or lost observation
must never send another email, retry a mutation or turn an existing denial into a success.
Reconcile an interrupted business request through that operation's own read or idempotency
contract. Discard local state on cancellation, restart, challenge replacement, sign-out, session
replacement (including the same account) or origin change. Reject stale callbacks on both sides.

## Outcomes to verify

| Case                                                                 | Observation           | Android action                               |
| -------------------------------------------------------------------- | --------------------- | -------------------------------------------- |
| Valid Play evidence, invalid or missing required Turnstile           | No bypass             | Preserve the existing challenge failure      |
| Matching positive verdict and valid Turnstile                        | Positive              | Apply all remaining checks                   |
| Device without Play services, unavailable SDK or capability disabled | Unavailable or absent | Continue with the current challenge          |
| Timeout, quota exhaustion or unevaluated result                      | Unknown               | Continue without waiting or automatic replay |
| Unrecognized app, unlicensed install or failed device verdict        | Negative              | Keep existing policy                         |
| Wrong binding, expired attempt, replay or changed session            | Discard               | Never resume the old operation               |

Limit telemetry to aggregate counts by action and outcome. Keep tokens, binding values, raw verdicts,
credentials and identifiers out of logs, analytics, crash reports and persistent client storage.
Turning off capability issuance must leave the current challenge usable without an app update.

## Before implementation

- **Producer** — Review the observation policy and correlation model. Publish the exact capability,
  attempt lifetime, canonical binding, submission and error schemas, fixtures and privacy controls
  before enabling clients. Test concurrent claims, invalid Turnstile with positive Play evidence,
  provider outage and stale sessions. Prove that observation alone cannot trigger any operation.
- **Android** — Pin the published contract and test every outcome above, including cancellation and
  a late callback after signing back in. Keep the existing challenge available throughout.
- **Release** — Verify a Play-distributed build and a device without Play services. Record signing
  configuration identity, distribution track, capability and outcomes without raw evidence.
  Review any future enforcement or challenge replacement separately.
