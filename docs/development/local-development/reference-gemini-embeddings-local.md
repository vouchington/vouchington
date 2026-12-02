# Gemini Embeddings (local)

[Back to Dev Environment Reference](README.md#gemini-embeddings-local)

When no `VERTEX_*` environment variable is set, local stacks (`./dev/servers` and Playwright)
install an in-process fake Vertex (`dev/fake-vertex.mts`) automatically. It answers online
(`:embedContent`) and batch (`batchPredictionJobs` and GCS object) requests with deterministic unit
vectors and makes no network calls, so local embedding jobs and similarity panels work without a
dev Google Cloud project.

The fake never activates when `NODE_ENV` or `ENVIRONMENT` is `staging` or `production`. Deployed
environments remain unchanged and fail fast through `assertVertexEnvironment()` when any required
`VERTEX_*` variable is missing.

## Opting into a real development GCP project

Setting any `VERTEX_*` variable disables the fake and routes requests through the same AWS
workload identity federation path as deployed workloads. Configure a development Google Cloud
project, its AWS identity provider, and a service account that the AWS identity can impersonate.
The standard AWS credential chain must resolve that permitted identity; Google application default
credentials are not an application authentication mode.

The [environment contract](../local-env-vars.md) owns the non-secret Vertex project, location,
bucket, and federation inputs. Follow the private infrastructure runbook to obtain those values in
`~/voucha.env`, and keep AWS credentials in your normal local credential configuration outside the
repository.

After changing the local configuration, use the [managed local development workflow](README.md)
to regenerate the environment and restart services. Use an isolated development project rather
than staging or production resources.
