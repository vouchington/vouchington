# Staging Turnstile Test Mode

This staging-only test mode lets authorized QA exercise protected flows without
production challenge behavior. Configuration values, operator commands, and
environment endpoints are maintained in the private `vouchington-infra`
runbook.

## Safety contract

- Enable the mode only in the explicitly authorized non-production environment
  and only for a bounded QA window.
- Verify the environment before and after the change; production continues to
  require normal verification.
- Do not copy site keys, tokens, hostnames, or provider controls into tickets
  or public documentation.
- Revert after QA and verify normal challenge behavior using the checks below.

## Verify after enabling or reverting

1. Confirm that the staging [captcha configuration endpoint](../../backend/api/v1/captcha-config/captcha-config.mts)
   returns `always_approve` as `true` during QA and `false` after reversion. A visible challenge
   alone cannot confirm reversion. If the configuration read fails, the
   [web layout](../../web/app/root-layout-data.ts) shows the normal flow even when the
   [backend](../../backend/services/captcha/verify.mts) still skips verification.
2. Once the endpoint returns the expected value, wait one
   [shared read interval](../../web/lib/shared-read.ts) (`SHARED_READ_TTL_MS`) and reload the
   protected page. Each web server process can reuse an earlier
   [configuration read](../../web/lib/api/server/captcha-config.ts) until it expires.
   Verify that the flow skips the challenge during QA and resumes normal verification after reversion.

Record authorization, window, validation result, and reversion result in the
private operator record.
