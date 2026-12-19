'use client'

import { use, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { DEFAULT_UI_LOCALE, normalizeUiLocale } from '@ts-shared/languages/ui-locales'
import type { EnCatalog } from '@ts-shared/ui-messages'
import { mergeMessages } from './use-translations'
import { routeCatalogKey } from './localization-query'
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
  catalogPathname,
}: {
  children: ReactNode
  initialCatalog: EnCatalog
  initialLocale: string
  catalogPathname: string
}) {
  const pathname = usePathname()
  const locale = normalizeUiLocale(useUiLocale()) ?? DEFAULT_UI_LOCALE
  // The root layout serialized `initialCatalog` for `catalogPathname` (the request path its
  // server-side loader keyed on), so it covers exactly the routes sharing that catalog key. Any
  // other key needs the browser loader. The decision depends only on props from the same server
  // render, never on client navigation timing, so a refresh racing a navigation cannot mislabel
  // the catalog. The server render never reaches the loader.
  const shouldLoadDestination =
    typeof window !== 'undefined' &&
    routeCatalogKey(locale, pathname) !== routeCatalogKey(initialLocale, catalogPathname)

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
