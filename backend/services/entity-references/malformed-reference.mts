import { isSlug, isUsername, isUUID, normalizeUrlForUrlTable } from '@modules/utils'
import { validateRssFeedUrl } from '@services/rss-feeds/validate-rss-feed-url'
import { isHostname } from '@ts-shared/utils/urls'

/** Whether no identifier form of the type accepts the value, so it can never name an entity. */
export function isMalformedReference(entityType: string, trimmed: string): boolean {
  if (isUUID(trimmed)) return false
  if (entityType === 'topic' || entityType === 'community') return false
  if (entityType === 'user') return !isUsername(trimmed)
  if (entityType === 'post') return !isSlug(trimmed.toLowerCase())
  if (entityType === 'rss_feed') return !validateRssFeedUrl(trimmed).valid
  if (entityType === 'url') {
    try {
      normalizeUrlForUrlTable(trimmed)
      return false
    } catch {
      return true
    }
  }
  if (entityType === 'url_hostname') return !isHostname(trimmed.toLowerCase())
  // Every other type has no identifier but its id.
  return true
}
