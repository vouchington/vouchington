interface Service {
  name: string
  keys: string[]
  aws?: string
  fallback?: string
  alternative?: string
  fallbackUnlessPrefix?: string
}

export const services: Service[] = [
  {
    name: 'Vertex AI and GCS',
    fallbackUnlessPrefix: 'VERTEX_',
    keys: [
      'VERTEX_PROJECT_ID',
      'VERTEX_PROJECT_NUMBER',
      'VERTEX_LOCATION',
      'VERTEX_BATCH_BUCKET',
      'VERTEX_WIF_POOL_ID',
      'VERTEX_WIF_PROVIDER_ID',
      'VERTEX_SERVICE_ACCOUNT_EMAIL',
    ],
    fallback: 'stand-in',
  },
  { name: 'Gemini', keys: ['GEMINI_API_KEY'] },
  { name: 'Google code exchange', keys: ['GOOGLE_CLIENT_SECRET', 'GOOGLE_CLIENT_ID'] },
  { name: 'OpenAI', keys: ['OPENAI_API_KEY'] },
  { name: 'Anthropic', keys: ['ANTHROPIC_API_KEY'], alternative: 'ANTHROPIC_AUTH_TOKEN' },
  { name: 'OpenRouter', keys: [], fallback: 'personal eval key required' },
  { name: 'Web Risk', keys: ['GOOGLE_WEB_RISK_API_KEY'] },
  {
    name: 'reCAPTCHA',
    keys: ['GOOGLE_RECAPTCHA_PROJECT_ID', 'GOOGLE_RECAPTCHA_API_KEY', 'GOOGLE_RECAPTCHA_SITE_KEY'],
  },
  {
    name: 'Turnstile',
    keys: ['NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY', 'CLOUDFLARE_TURNSTILE_SECRET_KEY'],
    fallback: 'stand-in',
  },
  { name: 'Stripe', keys: ['STRIPE_SECRET_KEY', 'STRIPE_PUBLISHABLE_KEY'] },
  { name: 'Stripe SQS', keys: ['STRIPE_EVENTS_SQS_QUEUE_URL'], aws: 'SQS' },
  {
    name: 'Apple Store',
    keys: [
      'APPLE_APP_STORE_SERVER_API_ISSUER_ID',
      'APPLE_APP_STORE_SERVER_API_KEY_ID',
      'APPLE_APP_STORE_SERVER_API_PRIVATE_KEY',
    ],
  },
  {
    name: 'Google Play',
    keys: ['GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL', 'GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY'],
  },
  {
    name: 'Play Pub/Sub',
    keys: ['GOOGLE_PLAY_PUBSUB_AUDIENCE', 'GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL'],
  },
  {
    name: 'Microsoft Store',
    keys: [
      'MICROSOFT_STORE_TENANT_ID',
      'MICROSOFT_STORE_CLIENT_ID',
      'MICROSOFT_STORE_CLIENT_SECRET',
    ],
  },
  {
    name: 'S3',
    keys: [
      'S3_BUCKET_IMAGES',
      'S3_BUCKET_IMAGE_UPLOADS',
      'S3_BUCKET_SITEMAPS',
      'S3_BUCKET_RENDERS',
      'S3_BUCKET_ASSETS',
      'S3_BUCKET_CRAWLS',
      'S3_BUCKET_USER_EXPORTS',
      'S3_BUCKET_QUARANTINE',
    ],
    aws: 'S3',
  },
  { name: 'Image Lambda AWS', keys: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'] },
  { name: 'SES', keys: [], aws: 'SES' },
  { name: 'Gmail SMTP', keys: ['GMAIL_SMTP_USER', 'GMAIL_SMTP_APP_PASSWORD'] },
  { name: 'SES inbound', keys: ['S3_BUCKET_SES_INBOUND'], aws: 'S3' },
  { name: 'Copyright evidence', keys: ['S3_BUCKET_COPYRIGHT_EVIDENCE'], aws: 'S3' },
  { name: 'Inbound SQS', keys: ['SES_INBOUND_SQS_QUEUE_URL'], aws: 'SQS' },
  { name: 'Bounce SQS', keys: ['SES_BOUNCE_SQS_QUEUE_URL'], aws: 'SQS' },
  { name: 'Firehose', keys: ['ANALYTICS_BACKEND'], aws: 'FIREHOSE' },
  {
    name: 'Athena',
    keys: ['ANALYTICS_ATHENA_WORKGROUP', 'ANALYTICS_ATHENA_CATALOG'],
    aws: 'ATHENA',
  },
  {
    name: 'DynamoDB media',
    keys: [
      'MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED',
      'MEDIA_DELIVERY_REGISTRY_TABLE',
      'MEDIA_DELIVERY_REGISTRY_REGION',
    ],
  },
  { name: 'CloudFront', keys: ['MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID'] },
  { name: 'Lightpanda', keys: ['LIGHTPANDA_TOKEN'] },
  { name: 'Mastodon', keys: ['FEDIVERSE_MASTODON_ACCESS_TOKEN'] },
  { name: 'Bluesky OAuth', keys: ['VOUCHA_BLUESKY_JWT_PRIVATE_KEYS_B64'], fallback: 'stand-in' },
  { name: 'Apple login', keys: ['APPLE_CLIENT_ID'] },
  { name: 'Google login', keys: ['GOOGLE_CLIENT_ID'] },
  { name: 'GitHub login', keys: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'] },
  { name: 'Facebook login', keys: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'] },
  { name: 'X login', keys: ['X_CLIENT_ID', 'X_CLIENT_SECRET'] },
  { name: 'LinkedIn login', keys: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'] },
  { name: 'Microsoft login', keys: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'] },
  { name: 'Web Push', keys: ['WEB_PUSH_PUBLIC_KEY', 'WEB_PUSH_PRIVATE_KEY', 'WEB_PUSH_SUBJECT'] },
  {
    name: 'DSA database',
    keys: ['DSA_TRANSPARENCY_DATABASE_URL', 'DSA_TRANSPARENCY_DATABASE_TOKEN'],
  },
  { name: 'Grafana IRM', keys: ['GRAFANA_IRM_HEARTBEAT_URL'] },
  { name: 'Tag Manager', keys: ['NEXT_PUBLIC_GTM_ID'], alternative: 'GTM_ID' },
  { name: 'API egress proxy', keys: ['API_EGRESS_PROXY_URL'], fallback: 'direct by default' },
  { name: 'Sentry server', keys: ['SENTRY_DSN'] },
  { name: 'Sentry web', keys: ['SENTRY_WEB_DSN'] },
  { name: 'PostgreSQL', keys: ['DATABASE_URL'] },
  { name: 'Valkey', keys: ['VALKEY_URL'] },
  { name: 'Worker proxy', keys: ['CF_WORKER_SECRET'] },
  { name: 'HTTP and RSS', keys: [] },
  { name: 'ActivityPub', keys: [] },
  { name: 'Bluesky search', keys: [] },
  { name: 'Lemmy', keys: [] },
  { name: 'PeerTube', keys: [] },
  { name: 'HN Algolia', keys: [] },
]

export function localServiceStatus(env: NodeJS.ProcessEnv): string {
  const set = (key: string) => Boolean(env[key]?.trim())
  const sharedAws = set('AWS_ACCESS_KEY_ID') && set('AWS_SECRET_ACCESS_KEY')
  const lines = services.map(({ name, keys, aws, fallback, alternative, fallbackUnlessPrefix }) => {
    const missing = keys.filter(key => !set(key))
    if (aws && !sharedAws) {
      missing.push(
        ...[`${aws}_AWS_ACCESS_KEY_ID`, `${aws}_AWS_SECRET_ACCESS_KEY`].filter(key => !set(key)),
      )
    }
    if (alternative && set(alternative)) return `  ${name}: configured`
    const useFallback = fallbackUnlessPrefix
      ? !Object.keys(env).some(key => key.startsWith(fallbackUnlessPrefix) && set(key))
      : missing.length > 0 || !keys.length
    if (fallback && useFallback) return `  ${name}: ${fallback}`
    if (missing.length) return `  ${name}: missing ${missing.join(' ')}`
    return `  ${name}: configured${keys.length || aws ? '' : ' (no key needed)'}`
  })
  return [
    'Local services (environment only, see docs/development/local-services.md)',
    ...lines,
  ].join('\n')
}

if (import.meta.main) console.log(localServiceStatus(process.env))
