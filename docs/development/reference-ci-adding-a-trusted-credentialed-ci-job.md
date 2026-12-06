# Adding a Trusted/Credentialed CI Job

[Back to CI Reference](ci.md)

Credential scoping (job-level secrets gated on `trusted-secret-context`) is in the `github-actions-authoring` skill. These are the predictable failure modes when wiring a new job that needs real cloud credentials (AWS OIDC role, external API keys).

Before renaming a repo variable, secret, workflow input, or package-boundary token, run
`./dev/audit-rename OLD_NAME NEW_NAME` and review the grouped old-name and new-name matches across
Vouchington app code, dev scripts, `.env.example`, and CI/deploy workflows. Search the separate
`vouchington-infra` checkout independently when the rename crosses its private deployment contract.

### 1. Concurrency belongs to the caller

A reusable test workflow declares no top-level `concurrency`: its area-workflow caller owns the group. A reusable's own group would be shared by every caller running it for the same revision, so one call would cancel or queue behind another. An area workflow's group starts with a literal area prefix, because under `workflow_call` `github.workflow` names the caller (`nightly.yml`) and would collide the area calls.
