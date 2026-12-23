# Launch security checks

Before opening public access, record the candidate revision for each deployable and the
evidence below in the private release record. Hold the launch if a required check fails or
the evidence is missing. Repeat the affected checks when a revision or setting changes.

## Confirm the reporting channel

Follow [the public reporting instructions](../../SECURITY.md) as an outside contributor.
Verify that the private form opens after sign-in without submitting a report. Record a
primary triage owner and a backup privately. Have both confirm access, notification
settings, and coverage for the acknowledgement window in the policy. GitHub manages
[private reporting](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately)
separately from the policy file. If the channel is unavailable, restore it or publish a
verified private alternative before launch. Keep report details out of public issues.

## Verify the candidate

1. Compare the effective rules on the default branch with the
   required checks reported by the [CI workflows](../../.github/workflows). Confirm
   the [Gitleaks scan and its gate](../../.github/workflows/gitleaks.yml) succeeded for
   the change entering the queue. Check that secret scanning and push protection are enabled.
2. Inspect the relevant [main test results](../../.github/workflows/main-tests.yml).
   Check the test reports for the behaviors below. A skipped suite or a result for a
   different revision leaves that behavior unverified. Check [Nightly](../../.github/workflows/nightly.yml)
   separately for integrations that need provider credentials.
3. For each artifact, match the revision and digest to the [build and validation evidence](../development/ci.md).
   Follow the [deployment handoff](../overview/infrastructure/reference-deployment-ci-cd-flow.md)
   through the private receiver. Confirm the deployed revision, the recovery plan, and the
   [operator secrets checklist](../overview/infrastructure/reference-deployment-first-time-provisioning-checklist.md)
   before opening traffic.

## Regression evidence

Use these examples to locate results. When a boundary changes, include both an allowed case
and a rejected case in the owning suite. Record the run, attempt, outcome, and reviewer.
Keep raw logs, credentials, and customer data out of the record.

### Account and permission changes

- Check [session revocation](../../backend/services/jwt-session/revocation.test.mts) and
  [original MFA assurance](../../backend/services/jwt-session/assurance.test.mts) together.
  A cache miss cannot establish that a session is live. Granting a role or enrolling a
  factor cannot turn a previous sign-in into an MFA-verified staff session.
- Check that administrator and [site moderator](../../backend/api/v1/sessions-authentication/__tests__/moderator-mfa.test.mts)
  authority needs a verified second factor. The roles are listed once, in
  [`mfa-required-roles`](../../backend/modules/utils/mfa-required-roles.mts). Before opening traffic,
  tell every current moderator to add a factor and sign in again; until then they cannot moderate.
- For a [sensitive account change](../../backend/services/mfa/account-change.test.mts),
  verify which sessions survive, that only one concurrent change can use the proof, and
  that a rollback restores the prior state. Check notification delivery separately from
  successful queue admission.
- Distinguish sign-in from permission to act. A suspended user retains
  [access for appeals](../overview/architecture/reference-auth-overview-stateless-session-architecture.md).
  Check both [sign-in](../../backend/api/v1/sessions-authentication/__tests__/auth-mfa.status-totp.test.mts)
  and [restricted account changes](../../backend/api/v1/sessions-authentication/__tests__/auth-passkeys.suspension-guard.test.mts).
  For a denied mutation, verify the response and the absence of unintended writes or queued work.
- Compare [moderation note deletions](../../backend/api/v1/users/__tests__/mod-notes.test.mts)
  by the author and an unrelated user. Read the notes again as staff to verify the result.
- Compare the serialized [member and staff appeal fixtures](../../backend/test-helpers/api-fixtures/native-member-appeal-cases.test.mts)
  with populated staff drafts. Confirm the member response omits staff-only fields and values.
  Check the corresponding API responses separately for each supported role.

### Other regression suites

| Boundary                                                                            | Evidence to look for                                                                                                                                                                |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Browser requests](../requirements/security/CSRF.md)                                | [Edge header handling](../../cloudflare-worker/src/origin-request.security-headers.test.mts) and [API origin decisions](../../backend/api/app.origin.test.mts)                      |
| [Authentication](../overview/architecture/auth-overview.md)                         | [Deployed signing key requirements](../../ts-shared/session-jwt/configuration.test.mts)                                                                                             |
| Authorization                                                                       | [Conversation access by role](../../backend/services/conversations-messages/authorization.test.mts) and [API key permissions](../../backend/services/api-keys/permissions.test.mts) |
| [Outbound requests](../requirements/security/SECURITY.md)                           | [Browser crawl](../../backend/services/browser-crawl/ssrf.test.mts) and [robots retrieval](../../backend/services/urls-domains-robots/__tests__/fetch-robots-ssrf.test.mts)         |
| [OAuth grants](../requirements/security/OAUTH-AUTHORIZATION-SERVER.md)              | [Refresh rotation and revocation](../../backend/services/oauth-authorization-server/refresh-tokens.test.mts)                                                                        |
| [Telemetry](../requirements/security/reference-security-observability-scrubbing.md) | [Credential redaction](../../ts-shared/utils/sentry-scrub-options.test.mts) and [Worker integration](../../cloudflare-worker/src/__tests__/sentry.test.mts)                         |
