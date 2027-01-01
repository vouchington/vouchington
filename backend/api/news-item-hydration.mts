import { getRssFeedItemByIdCachedBatch } from '@services/entity-fetch'

type StoryItemGroup = Record<string, { item_ids: readonly string[] }>

/**
 * Loads a news page's primary items at once, and then only the story preview and expansion items
 * the page does not already return, so primary items never wait for the story lookups.
 */
export function hydrateNewsItems(
  primaryIds: readonly string[],
  ...storyGroups: Array<Promise<StoryItemGroup>>
) {
  const primaryItems = getRssFeedItemByIdCachedBatch([...primaryIds])
  const memberIds = Promise.all(storyGroups).then(groups => {
    const primary = new Set(primaryIds)
    const ids = new Set<string>()
    for (const group of groups) {
      for (const page of Object.values(group)) {
        for (const id of page.item_ids) {
          if (!primary.has(id)) ids.add(id)
        }
      }
    }
    return [...ids]
  })
  // Conditional and expected to be rare: only when a story adds items the page does not list, and
  // only their Valkey misses reach PostgreSQL.
  const memberItems = memberIds.then(ids =>
    ids.length > 0 ? getRssFeedItemByIdCachedBatch(ids) : [],
  )
  // Both returned promises must be consumed, or a failed lookup is an unhandled rejection.
  return {
    itemIds: memberIds.then(ids => [...primaryIds, ...ids]),
    items: Promise.all([primaryItems, memberItems]).then(([primary, members]) => [
      ...primary,
      ...members,
    ]),
  }
}
