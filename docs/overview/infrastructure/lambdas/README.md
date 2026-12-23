# Lambdas

Source entrypoint: [lambdas/README.md](../../../../lambdas/README.md)

AWS Lambda source packages validated by Vouchington alongside the Vouchington backend. Each Lambda is a
separate workspace package with its own `handler.mts` entrypoint. Vouchington dispatches the validated
source revision to `vouchington/vouchington-infra`. The successful `main-lambdas` run publishes the
attempt-bound image-resize ZIP that infrastructure verifies and copies into its durable deployment
store; infrastructure continues to own deployment and topology.

See the [image-resize docs](image-resize/README.md).
