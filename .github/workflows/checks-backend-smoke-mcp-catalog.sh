#!/usr/bin/env bash
set -euo pipefail

export NODE_ENV=test
export S3_BUCKET_IMAGES=test-images
export S3_BUCKET_IMAGE_UPLOADS=test-image-uploads
export S3_BUCKET_SITEMAPS=test-sitemaps
export S3_BUCKET_RENDERS=test-renders
export S3_BUCKET_ASSETS=test-assets
export S3_BUCKET_CRAWLS=test-crawls
export S3_BUCKET_USER_EXPORTS=test-user-exports
export S3_BUCKET_QUARANTINE=test-quarantine
bun --no-env-file ci/check-live-mcp-catalog.mjs
pnpm run mcp:catalog -- --check
