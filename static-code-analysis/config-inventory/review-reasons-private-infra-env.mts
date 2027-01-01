export const PRIVATE_INFRA_ENV_REVIEW_REASONS = [
  [
    'CSP_BROWSER_UPLOAD_ORIGINS',
    'Private infrastructure injects exact origins; local config uses synthetic origins.',
  ],
  ['S3_BUCKET_ASSETS', 'Private infrastructure injects the deployment bucket name.'],
  [
    'S3_BUCKET_PRIVATE_MEDIA',
    'Private infrastructure supplies the bucket name for original media uploads.',
  ],
  ['SITEMAPS_ORIGIN', 'Deployment origin is owned and injected by private infrastructure.'],
  ['SITE_ORIGIN', 'Canonical deployed origin is owned and injected by private infrastructure.'],
] as const
