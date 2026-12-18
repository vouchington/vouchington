import { headers } from 'next/headers'
import * as Sentry from '@sentry/nextjs'
import { getContentLimits } from '@/lib/api/server/content-limits'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getGlobalServerFeatureFlags } from '@/lib/feature-flags/server'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'

/** Every read the root layout needs, started together so none waits on another. */
export async function loadRootLayoutData() {
  const [t, user, headersList, uiLocale, globalFeatureFlags, hackerNewsConfig, contentLimits] =
    await Promise.all([
      getTranslations(),
      getCurrentUser(),
      headers(),
      getResolvedUiLocale(),
      getGlobalServerFeatureFlags(),
      getHackerNewsConfig(),
      // Forms only use these caps to warn early; the server enforces them on every write, so a
      // failed read degrades to no client-side cap instead of failing the page.
      getContentLimits().catch((err: unknown) => {
        Sentry.captureException(err)
        return null
      }),
    ])
  return { t, user, headersList, uiLocale, globalFeatureFlags, hackerNewsConfig, contentLimits }
}
