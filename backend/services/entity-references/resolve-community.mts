import { getCommunityByAnyCachedBatch } from '@services/communities/get-cached'

export type CommunityReference = { id: string; slug: string }

/** Community ids or slugs through the community cache. A private community still resolves; the caller authorizes. */
export async function resolveCommunities(
  references: readonly string[],
): Promise<Array<CommunityReference | null>> {
  const lookups = references.flatMap((reference, order) => {
    const trimmed = reference.trim()
    return trimmed ? [{ value: trimmed, order }] : []
  })
  const communities =
    lookups.length === 0 ? [] : await getCommunityByAnyCachedBatch(lookups.map(l => l.value))
  const communitiesByOrder = new Map(lookups.map(({ order }, index) => [order, communities[index]]))
  return references.map((_reference, order) => {
    const community = communitiesByOrder.get(order)
    return community ? { id: community.id, slug: community.slug } : null
  })
}
