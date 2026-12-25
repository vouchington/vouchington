import { listModlogPostFacts, type ModlogPostFacts } from './modlog-post-facts.mts'

/** The posts a page of community moderation history names, keyed by id. */
export async function loadModlogContext(input: {
  communityId: string
  actions: ReadonlyArray<{ post_id: string | null }>
  /**
   * `canViewPostsBatch` for this viewer, including what they may read as a community moderator.
   * Passed in: the posts package depends on this one.
   */
  canViewPosts: (posts: Array<{ id: string }>) => Promise<Map<string, boolean>>
  viewerCanReinstate: boolean
}): Promise<{ posts: Record<string, ModlogPostFacts> }> {
  const { actions, canViewPosts, communityId, viewerCanReinstate } = input
  const postIds = [...new Set(actions.flatMap(action => action.post_id ?? []))]
  const openable = await canViewPosts(postIds.map(id => ({ id })))
  const posts = await listModlogPostFacts({
    communityId,
    postIds,
    openablePostIds: postIds.filter(id => openable.get(id)),
    viewerCanReinstate,
  })
  return { posts: Object.fromEntries(posts.map(post => [post.id, post])) }
}
