import type { EnCatalog } from '@ts-shared/ui-messages'
import { createMessagesCache } from '@vouchington/localization/react'
import { loadClientMessages } from './load-client-messages'
import { routeCatalogKey } from './localization-query'

/** Different slugs can request the same localized catalog. Share reads by the API query. */
function createRouteMessagesCache(
  loadMessages: (locale: string, selectors: readonly string[]) => Promise<EnCatalog>,
) {
  const cache = createMessagesCache((key: string) => {
    const separator = key.indexOf('\u0000')
    return loadMessages(key.slice(0, separator), key.slice(separator + 1).split(','))
  })
  return {
    getMessagesPromise: (locale: string, pathname: string) =>
      cache.getMessagesPromise(routeCatalogKey(locale, pathname)),
    invalidateMessages: (locale: string, pathname: string) =>
      cache.invalidateMessages(routeCatalogKey(locale, pathname)),
    seedMessages: (locale: string, pathname: string, messages: EnCatalog) =>
      cache.seedMessages(routeCatalogKey(locale, pathname), messages),
  }
}

const routeMessagesCache = createRouteMessagesCache(loadClientMessages)
export const {
  getMessagesPromise: getRouteMessagesPromise,
  invalidateMessages: invalidateRouteMessages,
  seedMessages: seedRouteMessages,
} = routeMessagesCache
