# Local service setup

Run `./dev/initialize web` or `./dev/status` in this worktree. Configured means the listed
variables are present. Stand-ins and keyless services share separate summary lines. Each remaining
line lists what to set. Optional gaps affect individual features and allow startup. The report
reads the S3 and analytics modes but cannot verify credentials, permissions, accounts, running
listeners or remote resources. Use dev accounts only. Follow [local environment setup](local-env-vars.md)
for credentials and generated settings. Missing login providers leave other sign-in methods available.

For AWS, obtain dev credentials from your AWS administrator. S3, SES, SQS, Athena and Firehose
accept `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` or a complete pair prefixed with the service
name and underscore (for example `SES_AWS_ACCESS_KEY_ID` and `SES_AWS_SECRET_ACCESS_KEY`).
Temporary credentials also need the matching session token. Inbound mail and copyright evidence require `LOCAL_S3=real` even if their bucket names are set.
Queue consumers need a queue URL and SQS credentials. SDK profiles may work for the image Lambda
even if the report flags its environment pair.

## Models and verification

- **Vertex AI and GCS** — `VERTEX_PROJECT_ID`, `VERTEX_PROJECT_NUMBER`, `VERTEX_LOCATION`, `VERTEX_BATCH_BUCKET`, `VERTEX_WIF_POOL_ID`, `VERTEX_WIF_PROVIDER_ID`, `VERTEX_SERVICE_ACCOUNT_EMAIL`. Fake embeddings unless any Vertex setting is present. Real batches need a dev Google Cloud bucket, workload identity federation and AWS SDK credentials.
- **Gemini** — `GEMINI_API_KEY`. Google AI Studio. Gemini calls need a key even with fake Vertex.
- **Google code exchange** — `GOOGLE_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`. Google Cloud OAuth web app for broker sign-in. ID token login uses the client ID alone.
- **OpenAI** — `OPENAI_API_KEY`. OpenAI Platform project keys. OpenAI jobs need one.
- **Anthropic** — `ANTHROPIC_API_KEY`. Claude Console API keys. Claude jobs also accept a federated `ANTHROPIC_AUTH_TOKEN`.
- **OpenRouter** Classifier evals use a personal key from OpenRouter Settings via eval provider keys. No server variable.
- **Web Risk** — `GOOGLE_WEB_RISK_API_KEY`. Enable Web Risk in Google Cloud Credentials for remote URL checks.
- **reCAPTCHA** — `GOOGLE_RECAPTCHA_PROJECT_ID`, `GOOGLE_RECAPTCHA_API_KEY`, `GOOGLE_RECAPTCHA_SITE_KEY`. Google Cloud reCAPTCHA Enterprise. Assessments need all three. Match the browser site key.
- **Turnstile** — `NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY`, `CLOUDFLARE_TURNSTILE_SECRET_KEY`. Public test keys by default. See [Turnstile](local-env-vars.md#turnstile) for Cloudflare dashboard overrides.

## Payments

- **Stripe** — `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`. Stripe sandbox Developers keys for checkout and billing. Run `pnpm run stripe:listen` for local event delivery.
- **Stripe SQS** — `STRIPE_EVENTS_SQS_QUEUE_URL`. SQS console queue URL for routed events. The CLI listener works independently.
- **Apple Store** — `APPLE_APP_STORE_SERVER_API_ISSUER_ID`, `APPLE_APP_STORE_SERVER_API_KEY_ID`, `APPLE_APP_STORE_SERVER_API_PRIVATE_KEY`. App Store Connect in-app purchase key for server lookups. Sandbox signed payload verification is separate.
- **Google Play** — `GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY`. Cloud IAM service account with Play Console access for subscription lookups.
- **Play Pub/Sub** — `GOOGLE_PLAY_PUBSUB_AUDIENCE`, `GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL`. Cloud Pub/Sub push subscription and service identity for notification verification.
- **Microsoft Store** — `MICROSOFT_STORE_TENANT_ID`, `MICROSOFT_STORE_CLIENT_ID`, `MICROSOFT_STORE_CLIENT_SECRET`. Entra app linked in Partner Center for purchase verification.

## Storage, mail and analytics

- **S3** — Web worktrees use the emulator by default for uploads, crawls and exports. In backend or unknown modes, the report lists missing S3 and image Lambda settings as optional. For AWS, set `LOCAL_S3=real` and the [required bucket names](local-env-vars.md#configs) from your dev S3 account, then rerun web initialization. Missing credentials leave real storage operations unavailable.
- **Image Lambda AWS** — Only web worktrees use the emulator for images and cached renders. Real mode needs `S3_BUCKET_IMAGES` and `S3_BUCKET_RENDERS` and uses the AWS SDK credential chain.
- **SES** Verify a sender in SES for outbound mail. Local app startup works without delivery.
- **Gmail SMTP** — `GMAIL_SMTP_USER`, `GMAIL_SMTP_APP_PASSWORD`. Google Account app password for explicit Gmail sends. SES is independent.
- **SES inbound** — `S3_BUCKET_SES_INBOUND`. SES receipt rule destination in S3. Reconciliation skips without a bucket.
- **Copyright evidence** — `S3_BUCKET_COPYRIGHT_EVIDENCE`. Versioned S3 bucket for retaining raw notices. Intake also needs SES routing.
- **Inbound SQS** — `SES_INBOUND_SQS_QUEUE_URL`. SQS console inbound queue. Bucket reconciliation can run separately.
- **Bounce SQS** — `SES_BOUNCE_SQS_QUEUE_URL`. SQS console feedback queue. Bounce processing skips without it.
- **Firehose** — `ANALYTICS_BACKEND`. Use `ANALYTICS_BACKEND=local` for files without AWS credentials or `ANALYTICS_BACKEND=firehose` for remote streams. Analytics defaults to disabled.
- **Athena** — `ANALYTICS_ATHENA_WORKGROUP`, `ANALYTICS_ATHENA_CATALOG`. Athena console query resources. Local files do not power remote reports.
- **DynamoDB media** — `MEDIA_DELIVERY_REGISTRY_PUBLICATION_ENABLED`, `MEDIA_DELIVERY_REGISTRY_TABLE`, `MEDIA_DELIVERY_REGISTRY_REGION`. Required in every edge enforcement mode (including `off`) because `lambdas/image-resize` resolves each placement's content-addressed `s3_key` from the registry table. Web worktrees publish to a table in the S3 emulator; in real mode, obtain table and region from dev infrastructure.
- **CloudFront** — `MEDIA_DELIVERY_CLOUDFRONT_DISTRIBUTION_ID`. Web worktrees use an emulator distribution for registry invalidations. In real mode, use a CloudFront console distribution; both media services need AWS SDK access.

## Crawling and federation

- **Lightpanda** — `LIGHTPANDA_TOKEN`. Lightpanda Cloud dashboard for browser rendering. HTTP crawling still works.
- **Mastodon** — `FEDIVERSE_MASTODON_ACCESS_TOKEN`. Instance developer settings, user token with read:search. Status results are partial without it.

## Sign-in

- **Bluesky OAuth** — `VOUCHA_BLUESKY_JWT_PRIVATE_KEYS_B64`. Local signing uses a test key. Real clients need a signing keyset and reachable metadata.
- **Apple login** — `APPLE_CLIENT_ID`. Apple Developer Services ID.
- **Google login** — `GOOGLE_CLIENT_ID`. Google Cloud OAuth client. Code exchange also needs `GOOGLE_CLIENT_SECRET`.
- **GitHub login** — `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`. GitHub Developer Settings OAuth app.
- **Facebook login** — `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`. Meta for Developers app.
- **X login** — `X_CLIENT_ID`, `X_CLIENT_SECRET`. X Developer Portal OAuth app.
- **LinkedIn login** — `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`. LinkedIn Developers app.
- **Microsoft login** — `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`. Entra app registration.

## Delivery and monitoring

- **Web Push** — `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT`. Init generates VAPID settings. Delivery needs a browser subscription.
- **DSA database** — `DSA_TRANSPARENCY_DATABASE_URL`, `DSA_TRANSPARENCY_DATABASE_TOKEN`. EU Transparency Database onboarding for remote statements. Local decisions remain available.
- **Grafana IRM** — `GRAFANA_IRM_HEARTBEAT_URL`. Grafana IRM heartbeat integration. Worker runs without pings.
- **Tag Manager** — `NEXT_PUBLIC_GTM_ID` or `GTM_ID` from a Google Tag Manager web container. Optional browser tags.
- **API egress proxy** — `API_EGRESS_PROXY_URL` from the proxy operator for routes enabled by dynamic config. Direct connections work by default.
- **Sentry server** — `SENTRY_DSN`. Backend and Worker reporting use Sentry project client keys in deployed environments. Local reporting stays off.
- **Sentry web** — `SENTRY_WEB_DSN`. Web project client keys supply browser config for the Worker tunnel. Local setup does not verify delivery.

## Local infrastructure and public endpoints

- **PostgreSQL** — `DATABASE_URL`. Init prepares the local database.
- **Valkey** — `VALKEY_URL`. Init starts a local container for queues and cache.
- **Worker proxy** — `CF_WORKER_SECRET`. Init generates the shared secret for local upstreams.
- **HTTP and RSS** Public crawls, feeds and podcast sources need network access. Saving crawl bodies also needs S3.
- **ActivityPub** WebFinger, NodeInfo and federation use remote hosts. Delivery needs a reachable instance and actor keys.
- **Bluesky search** Public AppView search uses the default host.
- **Lemmy** Public search uses the default instance.
- **PeerTube** Public video search uses the default index.
- **HN Algolia** Public Hacker News lookup needs no key.
