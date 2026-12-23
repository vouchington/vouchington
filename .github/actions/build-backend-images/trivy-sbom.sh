#!/usr/bin/env bash
set -euo pipefail
# Gating already happened in "Scan OS packages in images with Trivy" above; this step only
# runs once that step has passed, so a vulnerability filter here can never
# trigger. Keep the SBOM free of vulnerability filters so it remains a
# complete OS and language package component inventory, not a truncated
# copy of the gate.
sboms=()
for target in api $ACTIVE_WORKER_IMAGES; do
  TRIVY_TIMEOUT=15s trivy image \
    --cache-backend memory \
    --quiet \
    --skip-db-update \
    --exit-code 0 \
    --format cyclonedx \
    --output "sbom-${target}.cdx.json" \
    "$IMAGE_REPOSITORY/$target:$IMAGE_TAG" &
  sboms+=("$!")
done
sbom_exit=0
for sbom in "${sboms[@]}"; do
  wait "$sbom" || sbom_exit=$?
done
exit "$sbom_exit"
