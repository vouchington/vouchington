# Deployed Error Investigation

This public guide describes the safety boundary for investigating a deployed
error. Executable commands, account selection, resource identifiers, and
provider-specific access procedures belong in the private `vouchington-infra`
operator runbooks.

## Staging post-deployment audit

Confirm the intended environment and a separate version/completion timestamp
for every independently deployed component. A failed, cancelled, or skipped
component is undeployed; compare it with its last confirmed deployment.
Compare bounded windows immediately before and after each deployment. Empty
post-deployment windows are inconclusive, not healthy.

An authorized operator may use the private runbook to inspect alarms,
application logs, error monitoring, and dead-letter queue counts. Keep that
inspection read-only: report only component, deployment version, time window,
count, and redacted event class. Do not print or persist payloads, receipt
handles, tokens, account identifiers, or resource names. Never acknowledge,
delete, redrive, or purge queue messages during diagnosis.

Deployed services write redacted errors to the console even when Sentry is enabled.
For platform eval rejections, correlate the job and provider request IDs with the bounded provider explanation when available.

Error monitoring is optional. Missing or invalid monitoring configuration
disables telemetry without blocking the application; investigate through the
remaining approved signals. Stop on denied access, an environment mismatch, or
an action that would mutate data or infrastructure.

## Escalation

Escalate a confirmed regression with bounded, redacted evidence and the last
known-good deployment. Production diagnosis requires separate explicit
authorization. Do not alter application or retry policy from one timeout.

## Related references

- [Error handling](../overview/architecture/error-handling.md)
- [Valkey memory recovery](valkey-memory-recovery.md)
