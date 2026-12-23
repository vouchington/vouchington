# CI dependency images

Merge-group jobs start on separate hosted runners and each needs its own image pull. Their concurrent requests exhausted the public `mirror.gcr.io` Artifact Registry quota and ejected unrelated changes. The earlier move away from anonymous Docker Hub pulls addressed a different quota, but a shared public mirror was still an unowned dependency. CI therefore copies its declared upstream images to separate Vouchington GHCR dependency packages and consumes exact reviewed digests. The source registry remains the authoritative source of image bytes; GHCR is the controlled distribution point.

Dependabot owns the first `FROM` in each Dockerfile; [GitHub documents its multi-stage limitation](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/manage-your-dependency-security/configure-private-registries#docker), so secondary stages need separate updaters.

## Bootstrap and recovery

The producer workflow must be merged before any consumer points at its GHCR packages. Run its manual dispatch on main and check that every inventory entry has a successful exact-digest verification in the job summary. Newly published GHCR packages default to private. A package administrator must change each dependency package's visibility to **Public** in GitHub package settings; public visibility cannot be undone. Verify an unauthenticated exact-digest pull for the relevant runner architectures before merging the consumer change. Service containers start before checkout and cannot use a repository token to pull a private package; forked PRs also need anonymous access.

For a failed scheduled run, inspect its failed stage and keep the existing consumed digest. If an approved digest is unavailable at the source, restore its availability or review a new digest in a PR, then rerun the producer workflow. If a GHCR approved tag points to different bytes, stop and investigate; the copier refuses to overwrite that immutable tag. A successful manual dispatch after repair restores a missing copy without deleting older versions.
