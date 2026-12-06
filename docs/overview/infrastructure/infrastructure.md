# Infrastructure

AWS infrastructure for staging and production environments is managed by OpenTofu in the private
[`vouchington-infra`](https://github.com/vouchington/vouchington-infra) repository. Vouchington owns
the application and publishes immutable deployment artifacts; it does not apply infrastructure or
mutate AWS or Cloudflare providers.

Docker images are pushed to ECR, where Fargate pulls and SOCI lazy loading are available. The ALB wires host-header listener rules from the active OpenTofu environment.

## Contents

- <a id="architecture-overview"></a>[Architecture Overview](reference-infrastructure-architecture-overview.md)
- <a id="ecs-services"></a>[ECS Services](reference-infrastructure-architecture-overview.md)
- <a id="postgresql"></a>[PostgreSQL (staging RDS, production Aurora Serverless v2)](reference-infrastructure-architecture-overview.md)
- <a id="valkey-strategy"></a>[Valkey Strategy](reference-infrastructure-architecture-overview.md)
