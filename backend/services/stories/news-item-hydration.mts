import { getRssFeedItemByIdCachedBatch } from '@services/entity-fetch'

type StoryItemGroup = Record<string, { item_ids: readonly string[] }>

/**
 * Loads a news page's items and its story preview and expansion items in one batch, once the story
 * groups resolve. Nothing here waits for the discussion post lookup.
 */
export function hydrateNewsItems(
  primaryIds: readonly string[],
  ...storyGroups: Array<Promise<StoryItemGroup>>
) {
  const itemIds = Promise.all(storyGroups).then(groups => {
    const ids = new Set(primaryIds)
    for (const group of groups) {
      for (const page of Object.values(group)) {
        for (const id of page.item_ids) ids.add(id)
      }
    }
    return [...ids]
  })
  // Both returned promises must be consumed, or a failed lookup is an unhandled rejection.
  return { itemIds, items: itemIds.then(ids => getRssFeedItemByIdCachedBatch(ids)) }
}
