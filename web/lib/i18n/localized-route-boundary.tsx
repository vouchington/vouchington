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
  // The SSR catalog was loaded for the route that actually rendered, so it is correct for the
  // first render's pathname whatever the request headers said. Only a later pathname needs the
  // browser loader; the server render never reaches it.
  // oxlint-disable-next-line react/hook-use-state -- captured once per mount; no setter needed
  const [firstPathname] = useState(pathname)
  const shouldLoadDestination = locale !== initialLocale || pathname !== firstPathname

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
