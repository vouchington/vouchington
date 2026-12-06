# CI/CD workflows

- Load skills: `github-actions-authoring`, `github-actions-rules`, `review-ci-logs`.
- Validate workflow and composite action changes with `pnpm exec vitest run --project github-actions`.
- After a runner label or timeout change run `node ci/check-live-workflow-topology.mts`;
  `pnpm run no-mistakes` does not check it.
- Merge-group `cancel-<job>` jobs stay checkout-free.
