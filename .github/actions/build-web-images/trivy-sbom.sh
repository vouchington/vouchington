#!/usr/bin/env bash
# Gating already happened in "Scan OS packages in web image with Trivy" above; this step
# only runs once that step has passed, so an exit-code/severity filter
# here can never trigger. Keep the SBOM free of vulnerability filters so it
# remains a complete OS and language package component inventory for the
# uploaded artifact, not a truncated gate report.
TRIVY_TIMEOUT=20s trivy image \
  --quiet \
  --skip-db-update \
  --exit-code 0 \
  --format cyclonedx \
  --output sbom-web.cdx.json \
  "$IMAGE_REPOSITORY/web:$IMAGE_TAG"

# A successful scan of a trimmed executable can silently contain only OS packages.
# Check a known traced dependency without pinning its version a second time.
if ! jq -e 'any(.components[];
  .name == "next" and (.version | length) > 0 and .purl == ("pkg:npm/next@" + .version)
)' sbom-web.cdx.json > /dev/null; then
  echo "::error::Web SBOM is missing a versioned Next.js npm component."
  exit 1
fi
