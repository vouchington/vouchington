# CAPTCHA & Bot Protection

Vouchington runs two complementary anti-abuse mechanisms on content-creation actions:

- **Cloudflare Turnstile** — an interactive challenge that is the **hard gate**: a missing or
  invalid token is rejected outright.
- **Google reCAPTCHA Enterprise** — an **invisible, score-based** signal layered _alongside_
  Turnstile on post/comment creation only. Monitor-only by default; it never replaces Turnstile.

## Action × provider matrix

| Action                    | Endpoint                                                           | Turnstile | reCAPTCHA Enterprise  |
| ------------------------- | ------------------------------------------------------------------ | --------- | --------------------- |
| Create post               | `POST /api/v1/posts`                                               | ✅        | ✅ (`create_post`)    |
| Create comment            | `POST /api/v1/posts` (with `parent_post_id`)                       | ✅        | ✅ (`create_comment`) |
| Create community post     | `POST /api/v1/communities/:idOrSlug/posts`                         | ✅        | ✅ (`create_post`)    |
| Create community comment  | `POST /api/v1/communities/:idOrSlug/posts` (with `parent_post_id`) | ✅        | ✅ (`create_comment`) |
| Create community          | `POST /api/v1/communities`                                         | ✅        | ❌                    |
| Submit report             | `POST /api/v1/reports`                                             | ✅        | ❌                    |
| Submit dispute            | `POST /api/v1/disputes`                                            | ✅        | ❌                    |
| Submit appeal             | `POST /api/v1/appeals`                                             | ✅        | ❌                    |
| Recommend topic           | `POST /api/v1/posts` (topic recommendation)                        | ✅        | ❌                    |
| Request email login token | `POST /api/v1/auth/email-address/tokens`                           | ✅        | ❌                    |

Story and RSS-item discussions reuse existing source content, so their creation does not require
Turnstile, device attestation, or a reCAPTCHA assessment. Topic recommendation forms use the same `posts.create` challenge
action as other authored posts.

reCAPTCHA is intentionally scoped narrowly (post/comment creation) because it is billed per
assessment. The service helper (`@services/recaptcha`) is built to extend to other actions later.

## Order of checks

Both run inside the route handler, after the cheaper checks, so we never spend an assessment on a
request that was going to be rejected anyway:

```
authentication → authorization → rate limit → honeypot → Turnstile (hard gate) → reCAPTCHA (last)
```

reCAPTCHA runs **last** and only on requests that have already cleared everything else. On staging
only, DynamicConfig `turnstile-config.always_approve` can skip the Turnstile hard gate so MCP QA
can proceed; production never honors that field. See
[staging Turnstile always-approve](../../operations/staging-turnstile-always-approve.md).

## App Attest bypass

Native Apple clients that have completed [App Attest](app-attestation.md) key attestation send a
hardware-backed assertion instead of a Turnstile token; an invalid assertion is rejected outright
and never falls back to Turnstile.

The [Android Play Integrity proposal](android-play-integrity.md) keeps Turnstile required.
A Play verdict cannot grant the Apple bypass or extend a session.

## Low-score mutation proof

The Cloudflare Worker removes caller-supplied bot-score metadata and forwards a score only from
Cloudflare's request context. The API trusts that signal only on a Worker-authenticated origin
request and asks cookie-session mutations with a low score for a separate, generic proof. A client
answers it at most once per request: see the bot-challenge rule in
[Rules for every client](../../requirements/CLIENT-PARITY-MATRIX.md#rules-for-every-client). Missing
metadata intentionally leaves the request unchanged so deployments without granular Bot
Management degrade gracefully.

The generic Turnstile token travels in its own header rather than the route body's
`cf_turnstile_response`, so a successful retry does not spend one single-use token at two gates.
After a successful generic proof, the verified session receives a short-lived clearance. This
prevents repeated interactive challenges during a burst of protected writes while keeping the
clearance tied to that session rather than the account. A new session for the same account must
prove again. Operators can disable clearance through DynamicConfig; that setting takes
effect even for sessions whose earlier clearance has not expired. Route-specific CAPTCHA,
passkey, vote and request-signing checks still apply.
Native clients select the equivalent App Attest operation challenge with the shared `app-attest`
marker in that header and put its assertion in the dedicated bot-challenge App Attest headers. The
marker is not an exemption: the hardware-backed assertion must still verify against the generic
operation. The standard App Attest headers remain available for a distinct route-specific
assertion, so each single-use challenge is consumed only by its owning verifier. Because challenge
assertions share a monotonic device counter, a native client generating the generic assertion after
an earlier route assertion must re-sign the still-unused route challenge before retrying.

## reCAPTCHA behaviour

A valid score below `block_threshold` is always logged to Sentry, even in monitor mode. With
`blocking_enabled` the request is rejected with a generic error, so the client is never told a
reCAPTCHA score caused the rejection; otherwise (the default) the request proceeds.

Every failure path fails open: reCAPTCHA must never break content creation.

## Testing

reCAPTCHA has no usable score-based test key (Google's well-known keys are reCAPTCHA v2 and
return no `score`; Enterprise publishes none), so tests mock the assessment. Combined with the
deployed-environment guard, no real assessment is ever made in dev or test.

## Related

- Dynamic Config: [architecture](dynamic-config.md)
- Local env var matrix: [../../development/local-env-vars.md](../../development/local-env-vars.md)
- Feature flags vs DynamicConfig: [feature-flags.md](feature-flags.md)
