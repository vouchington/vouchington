# Supply-chain policy

[Back to Dependency Updates](dependency-updates.md#supply-chain-policy)

### pnpm hardening

Vulnerability detection
for npm dependencies is owned by GitHub Dependabot and advisory alerts and does not block deploys; do
not add a separate `pnpm audit` or OSV npm scan to CI.

### Dependabot cooldown and pnpm `minimumReleaseAge`

For a reviewed urgent pnpm release, add only the exact `package@version` selector to
`minimumReleaseAgeExclude` in `pnpm-workspace.yaml`; scoped packages use
`@scope/package@version`. Add the same selector to a `temporaryGroups` entry under
`pnpm-release-age-policy` in [the rules policy](../../.no-mistakes/rules/policies/dependencies.yml). That checked-in configuration is the audit trail: it records the selector set, rationale, and
`eligibleForRemovalAt` timestamp.
