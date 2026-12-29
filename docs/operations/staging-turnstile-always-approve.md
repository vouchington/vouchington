# Staging Turnstile Test Mode

This staging-only test mode lets authorized QA exercise protected flows without
production challenge behavior. Configuration values, operator commands, and
environment endpoints are maintained in the private `vouchington-infra`
runbook.

## Safety contract

The configuration default is true outside production. Only staging honors the flag.
A Valkey flush restores approval on staging. To test real challenges, set the staging
override to false, then clear the override after testing. Production always verifies.

Keep site keys, tokens, hostnames and provider controls out of tickets and public documentation.

## Verify after enabling or reverting

1. Confirm that the staging [captcha configuration endpoint](../../backend/api/v1/captcha-config/captcha-config.mts)
   returns `always_approve` as `true` by default and `false` during real challenge testing. A visible challenge
   alone cannot confirm reversion. If the configuration read fails, the
   [web layout](../../web/app/root-layout-data.ts) shows the normal flow even when the
   [backend](../../backend/services/captcha/verify.mts) still skips verification.
2. Once the endpoint returns the expected value, wait one
   [shared read interval](../../web/lib/shared-read.ts) (`SHARED_READ_TTL_MS`) and reload the
   protected page. Each web server process can reuse an earlier
   [configuration read](../../web/lib/api/server/captcha-config.ts) until it expires.
   Verify that the flow skips the challenge by default and resumes normal verification with the override.

Record authorization, window, validation result, and reversion result in the
private operator record.
