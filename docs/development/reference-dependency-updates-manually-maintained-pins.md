# Manually maintained pins

[Back to Dependency Updates](dependency-updates.md#manually-maintained-pins)

| Dependency               | Pinned in                                                                    | Why manual                                                   |
| ------------------------ | ---------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `pgvector/pgvector:pg18` | `.github/workflows/*.yml` service containers and `initialize-smoke-test.yml` | All service and inline image references use the same digest. |

The SOCI index-builder pin and its OpenTofu validation now belong to
[`vouchington-infra`](https://github.com/vouchington/vouchington-infra).

For `pgvector/pgvector:pg18`, review the upstream multi-architecture OCI digest in the
[mirror inventory](../../ci/dependency-mirror/images.json), wait for a successful GHCR copy, then update every
`ghcr.io/vouchington/dependency-pgvector` workflow reference together.
Then follow the [no-mistakes catalog procedure](dependency-updates.md#no-mistakes-releases) with
the new digest.
