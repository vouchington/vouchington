import type { EnCatalog } from '@ts-shared/ui-messages'
import { createMessagesCache } from '@vouchington/localization/react'
import { loadClientMessages } from './load-client-messages'
import { webLocalizationSearchParams } from './localization-query'
import { webSelectorsForPath } from './localization-selectors'

/** Different slugs can request the same localized catalog. Share reads by the API query. */
function createRouteMessagesCache(
  loadMessages: (locale: string, selectors: readonly string[]) => Promise<EnCatalog>,
) {
  const cache = createMessagesCache((key: string) => {
    const separator = key.indexOf('\u0000')
    return loadMessages(key.slice(0, separator), key.slice(separator + 1).split(','))
  })
  const key = (locale: string, pathname: string) => {
    const { locales, selectors } = webLocalizationSearchParams(
      locale,
      webSelectorsForPath(pathname),
    )
    return `${locales}\u0000${selectors}`
  }
  return {
    getMessagesPromise: (locale: string, pathname: string) =>
      cache.getMessagesPromise(key(locale, pathname)),
    invalidateMessages: (locale: string, pathname: string) =>
      cache.invalidateMessages(key(locale, pathname)),
    seedMessages: (locale: string, pathname: string, messages: EnCatalog) =>
      cache.seedMessages(key(locale, pathname), messages),
  }
}

const routeMessagesCache = createRouteMessagesCache(loadClientMessages)
export const {
  getMessagesPromise: getRouteMessagesPromise,
  invalidateMessages: invalidateRouteMessages,
  seedMessages: seedRouteMessages,
} = routeMessagesCache
