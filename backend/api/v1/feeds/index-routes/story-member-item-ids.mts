/** Story preview and expansion item ids the page does not already return as primary results. */
export function collectNonPrimaryStoryItemIds(
  primaryIds: Iterable<string>,
  ...groups: Array<Record<string, { item_ids: readonly string[] }>>
): string[] {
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
}
