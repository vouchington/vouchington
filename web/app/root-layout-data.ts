import { headers } from 'next/headers'
import * as Sentry from '@sentry/nextjs'
import { loadSourceNavIntent } from '@/lib/navigation/source-nav-intent'
import { getPlans } from '@/lib/api/server/memberships'
import { getCaptchaConfig } from '@/lib/api/server/captcha-config'
import { getContentLimits } from '@/lib/api/server/content-limits'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getGlobalServerFeatureFlags } from '@/lib/feature-flags/server'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'

/** Every read the root layout needs, started together so none waits on another. */
export async function loadRootLayoutData() {
  let flagsAvailable = true
  const [
    t,
    user,
    headersList,
    uiLocale,
    globalFeatureFlags,
    contentLimits,
    alwaysApprove,
    navIntentOverride,
    pageReady,
  ] = await Promise.all([
    getTranslations(),
    getCurrentUser(),
    headers(),
    getResolvedUiLocale(),
    getGlobalServerFeatureFlags(() => {
      flagsAvailable = false
    }),
    // Forms only use these caps to warn early; the server enforces them on every write, so a
    // failed read degrades to no client-side cap instead of failing the page.
    getContentLimits().catch((err: unknown) => {
      Sentry.captureException(err)
      return null
    }),
    getCaptchaConfig()
      .then(config => config.always_approve)
      .catch((err: unknown) => {
        Sentry.captureException(err)
        return null
      }),
    headers().then(list => loadSourceNavIntent(list.get('x-pathname') ?? '')),
    headers().then(async list => {
      if (list.get('x-voucha-request-kind') !== 'cache-fill') return false
      const pathname = list.get('x-pathname')
      // React.cache shares this exact no-argument read with PlansPage, including its rejection.
      if (pathname === '/plans') return !!(await getPlans().catch(() => null))
      return pathname === '/' || pathname === '/explore'
    }),
  ])
  return {
    t,
    user,
    headersList,
    uiLocale,
    globalFeatureFlags,
    contentLimits,
    alwaysApprove: alwaysApprove ?? false,
    navIntentOverride,
    publicDocumentReady:
      pageReady && !user && flagsAvailable && contentLimits !== null && alwaysApprove !== null,
  }
}
