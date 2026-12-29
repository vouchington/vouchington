import * as Sentry from '@sentry/nextjs'
import { interceptHistory } from './hooks/guard-history'
import { disableSentryClient, startConsentGatedSentryClient } from './sentry-client-consent'

// Chromium delivers native window popstate events in registration order, even
// with capture. Register before Next installs its router during hydration.
window.addEventListener('popstate', interceptHistory, true)

startConsentGatedSentryClient({
  init: options => Sentry.init(options),
  disable: () => disableSentryClient(Sentry.getClient()),
  close: () => Sentry.close(),
})

// The SDK exposes this hook through its browser conditional export.
// oxlint-disable-next-line import/namespace
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
