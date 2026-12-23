# Infrastructure

AWS resources, networking, and deployment for Vouchington.

## Documents

| File                                                | Description                                                                       |
| --------------------------------------------------- | --------------------------------------------------------------------------------- |
| [Infrastructure](./infrastructure.md)               | AWS resources and the boundary between Vouchington and `vouchington-infra`        |
| [Networking](./networking.md)                       | Public-IPv4 versus NAT egress decision                                            |
| [Deployment](./deployment.md)                       | Platform, immutable artifact handoff, traffic routing, and provisioning checklist |
| [Env Var Contract](./env-var-contract.md)           | Vouchington-owned typed env-var metadata and private deployment handoff           |
| [Environment Variables](./environment-variables.md) | Where env-var names, sensitivity and surfaces are owned                           |

## Runtime owner indexes

- [Cloudflare Worker](cloudflare-worker/README.md)
- [Lambdas](lambdas/README.md)

## Reference index

- [Deployment reference](reference-deployment-ci-cd-flow.md)
- [Deployment reference](reference-deployment-first-time-provisioning-checklist.md)
- [Deployment reference](reference-deployment-platform.md)
- [Infrastructure reference](reference-infrastructure-architecture-overview.md)
