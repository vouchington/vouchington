# Project Name Reference

[Back to Vitest Projects](reference-tests-vitest-projects.md#project-name-reference)

CI failure annotations start with the Vitest project in brackets. Translate that project directly
into the local command. For example:

```text
[backend-data-stores] backend/api/v1/memberships/refund.test.mts > suite > test
```

reproduces with:

```bash
pnpm exec vitest run --project backend-data-stores backend/api/v1/memberships/refund.test.mts
```

Aggregate scripts such as `test:backend`, `test:backend:default`, and `test:backend:core` select
additional projects and setup files. Use them for broader confidence only after running the exact
CI-named project; they are not substitutes for the isolation reproducer. For a one-off aggregate
selection, `pnpm run test:backend:default -- <file-a> <file-b> <file-c>` forwards all three filters
without passing the pnpm separator through to Vitest.

`backend-modules` does **not** use a DB `globalSetup`: a module that needs a database belongs in
`backend/data-stores/` or `backend/services/`, with its tests in `backend-data-stores`.
