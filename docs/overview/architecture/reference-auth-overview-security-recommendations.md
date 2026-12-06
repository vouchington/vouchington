# Authentication Overview reference

[Back to Authentication Overview](auth-overview.md)

## Security Recommendations

### Email OTP + a social login on the same inbox is not true MFA

Both email OTP and an OAuth provider whose account uses the same email address reduce to "control of
one email inbox." Combining two such factors does not satisfy a true two-factor requirement. To
achieve genuine MFA, users must enrol at least one **possession factor** (passkey or TOTP
authenticator app). The MFA system is enforced on the backend only for users who have enrolled such
a factor — the `userHasMfa` check in `authentication-flows.mts` reads `user_passkeys` and
`user_totp_authenticators` (not social accounts or email addresses).

### Sign-in only for discoverable passkeys (no silent account creation)

The discoverable passkey sign-in flow (`verifyDiscoverablePasskeyAuthentication` in
`backend/services/passkeys/discoverable-flows.mts`) rejects unknown credentials with 401 and
**never** creates a new account. After a credential verifies,
`issueDiscoverablePasskeyLogin` still refuses to mint a session unless the loaded user is that
credential's account. This prevents two classes of attack:

- **Silent account creation via stolen credentials** — an attacker who captures a credential
  response cannot create an account for a user who has not previously registered.
- **Credential enumeration** — 401 is returned regardless of whether the credential ID exists in
  the database or not, so the response does not reveal account membership.

Account creation still requires email OTP or OAuth (the existing sign-up flow).

## Summary

```
Anonymous visitor
  → web proxy creates UUIDv7 dt/st (no uid, no enrichment)

User logs in
  → /api/v1/auth/* validates credentials
  → enriched claims loaded from DB (roles, membership, trust tier)
  → new dt/st issued with uid + enrichment (rol, mpl, tt, rca, sca)
  → cookies set on browser

Authenticated request (hot path)
  → web proxy validates dt/st via PATCH /api/v1/session
  → now < sca: return existing JWT as-is (0 refresh Valkey calls)
  → backend verifies JWT signature + dt/st pairing and rejects revoked sid per request

Authenticated request (warm path)
  → now >= sca: check Valkey for revocation and staleness (single Lua script)
  → if clean: re-issue with existing enrichment, fresh sca

Authenticated request (cold path)
  → now >= rca or stale flag set: reload user from DB (1 Valkey script + 1 DB)
  → if the user row is gone: revoke + issue anon session
  → otherwise, including a suspended account: re-issue with fresh enrichment

User logs out
  → session revoked in Valkey (sid-scoped)
  → cookies cleared
```

A suspended account keeps that authenticated session. Ordinary writes are blocked by the
suspended-user write policy.
