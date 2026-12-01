import { isSlug, isUsername, isUUID, normalizeUrlForUrlTable } from '@modules/utils'
import { validateRssFeedUrl } from '@services/rss-feeds/validate-rss-feed-url'
import { parseHostnameReference } from '@services/urls-hostnames/parse-hostname-reference'

/** Whether no identifier form of the type accepts the value, so it can never name an entity. */
export function isMalformedReference(entityType: string, trimmed: string): boolean {
  if (isUUID(trimmed)) return false
  if (entityType === 'community') return false
  if (entityType === 'user') return !isUsername(trimmed)
  // A topic also resolves by name, so any non-blank text may name one.
  if (entityType === 'topic') return trimmed === ''
  if (entityType === 'post') return !isSlug(trimmed.toLowerCase())
  if (entityType === 'rss_feed') return !validateRssFeedUrl(trimmed).valid
  if (entityType === 'url') {
    try {
      normalizeUrlForUrlTable(trimmed, { preserveHttp: true })
      return false
    } catch {
      return true
    }
  }
  if (entityType === 'url_hostname') return parseHostnameReference(trimmed) === null
  // Every other type has no identifier but its id.
  return true
}
