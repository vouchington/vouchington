import { listModlogAutomodRules } from './modlog-automod-rules.mts'
import { listModlogPostFacts, type ModlogPostFacts } from './modlog-post-facts.mts'

/** The posts and automod rules a page of community moderation history names, keyed by id. */
export async function loadModlogContext(input: {
  communityId: string
  actions: ReadonlyArray<{ id: string; post_id: string | null }>
  /** `canViewPostsBatch` for this viewer. Passed in: the posts package depends on this one. */
  canViewPosts: (posts: Array<{ id: string }>) => Promise<Map<string, boolean>>
  viewerCanReinstate: boolean
  moderationSystemUserId: string
}): Promise<{
  posts: Record<string, ModlogPostFacts>
  automod_rules: Record<string, { rule_text: string | null }>
}> {
  const { actions, moderationSystemUserId, canViewPosts, communityId, viewerCanReinstate } = input
  const postIds = [...new Set(actions.flatMap(action => action.post_id ?? []))]
  const openable = await canViewPosts(postIds.map(id => ({ id })))
  const [posts, rules] = await Promise.all([
    listModlogPostFacts({
      communityId,
      postIds,
      openablePostIds: postIds.filter(id => openable.get(id)),
      viewerCanReinstate,
    }),
    listModlogAutomodRules({
      communityId,
      actionIds: actions.map(action => action.id),
      moderationSystemUserId,
    }),
  ])
  return {
    posts: Object.fromEntries(posts.map(post => [post.id, post])),
    automod_rules: Object.fromEntries(
      rules.map(({ action_id, rule_text }) => [action_id, { rule_text }]),
    ),
  }
}
