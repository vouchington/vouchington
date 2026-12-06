# Destructive Manual Workflows

[Back to CI Reference](ci.md)

- For staging ECS resets, discover the live backend and `voucha-worker-*-staging` services before
  scaling. Skip the reset if the backend or an active policy worker is absent, but include stale worker
  services in capture and restore so a retired deployment cannot keep database connections open.
