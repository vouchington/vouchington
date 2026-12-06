# Sentry Error Monitoring

[Back to Cloudflare Worker](README.md#sentry-error-monitoring)

- **Enabled:** only when `ENVIRONMENT` is `staging` or `production` and `SENTRY_DSN` is valid, via
  the shared `createVouchaSentryInitOptions()` gate (`ts-shared/utils/sentry-init-options.mts`). A
  missing or invalid deployed DSN disables reporting and emits one value-free warning per isolate;
  dev, CI, and test remain silent. This is independent of `PRODUCTION`, which only gates
  dev, CI, and test remain silent. This is independent of `PRODUCTION`, which only gates
  HSTS/strict-mode.
