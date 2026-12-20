# CPU worker entrypoint

- Load skills: `voucha-queue-authoring`, `job-queues`, `queue-rules`, `bounded-iteration`.
- CPU-only queues run here, and every worker queue must also be runnable here for local
  development. Placement is owned by `modules/worker-queue-inventory/worker-queue-policy.json`.
