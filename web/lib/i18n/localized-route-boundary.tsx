'use client'

import { use, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { DEFAULT_UI_LOCALE, normalizeUiLocale } from '@ts-shared/languages/ui-locales'
import type { EnCatalog } from '@ts-shared/ui-messages'
import { mergeMessages } from './use-translations'
import { getRouteMessagesPromise } from './route-messages-cache'
import { useUiLocale } from './ui-locale-context'

function RouteMessages({
  children,
  initialCatalog,
  locale,
  pathname,
  shouldLoadDestination,
}: {
  children: ReactNode
  initialCatalog: EnCatalog
  locale: string
  pathname: string
  shouldLoadDestination: boolean
}) {
  const catalog = shouldLoadDestination
    ? use(getRouteMessagesPromise(locale, pathname))
    : initialCatalog
  mergeMessages(locale, catalog)
  return children
}

/**
 * Holds route content until the destination's bounded backend catalog is ready. Root layouts
 * persist through client navigation, so their initial SSR catalog cannot supply destination-only
 * `extracted.*` copy.
 *
 * There is deliberately no Suspense boundary here. Next app-router navigations (push, replace,
 * refresh and back/forward) render inside a transition, so when `RouteMessages` suspends on the
 * destination catalog React keeps the previous page on screen and commits the new tree once the
 * catalog is merged: no blank column and no remount of shared layouts. The tree shape is the same
 * on the server, during hydration and on every client navigation. The initial tree also stays
 * outside Suspense: a server component can still throw `redirect()` or `notFound()` while React is
 * rendering it, and a parent boundary would stream a fallback with a 200 status before Next can
 * turn that outcome into a redirect or 404 response.
 */
export function LocalizedRouteBoundary({
  children,
  initialCatalog,
  initialLocale,
}: {
  children: ReactNode
  initialCatalog: EnCatalog
  initialLocale: string
}) {
  const pathname = usePathname()
  const locale = normalizeUiLocale(useUiLocale()) ?? DEFAULT_UI_LOCALE
  // `initialCatalog` was loaded for the route the root layout rendered, so it is correct only for
  // the pathname that was current when it arrived. Keep that pair together: a refresh re-renders
  // the root layout for the current URL with a new catalog, which re-bases the pair here. Only a
  // different pathname or locale needs the browser loader; the server render never reaches it.
  const [base, setBase] = useState({ catalog: initialCatalog, locale: initialLocale, pathname })
  if (base.catalog !== initialCatalog || base.locale !== initialLocale) {
    setBase({ catalog: initialCatalog, locale: initialLocale, pathname })
  }
  const shouldLoadDestination = locale !== base.locale || pathname !== base.pathname

  return (
    <RouteMessages
      initialCatalog={initialCatalog}
      locale={locale}
      pathname={pathname}
      shouldLoadDestination={shouldLoadDestination}
    >
      {children}
    </RouteMessages>
  )
}
