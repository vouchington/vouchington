import type { Post, PostElection, PostMetrics, ElectionVote } from '@/types/posts'
import type { AgentModeration, AgentModerationElection } from '@/types/agents'
import type { CommentTreeViewModel } from './comment-tree-view-model'

type CommentTreeNode = Post & { children: CommentTreeNode[] }

export interface CommentNodeData {
  post: Post
  children: CommentNodeData[]
  html: string | null
  election?: PostElection | undefined
  electionVote?: ElectionVote | undefined
  moderations?: AgentModeration[] | undefined
  moderationElections?: Record<string, AgentModerationElection> | undefined
  moderationElectionVotes?: Record<string, ElectionVote> | undefined
  communityName?: string | undefined
  bookmarks?: Record<string, boolean> | undefined
  /** A save or unsave request is still running. */
  isSaving?: boolean | undefined
  /** Public-eligible direct reply count; the loaded `children` can be fewer. */
  childrenCount?: number | undefined
  childrenCountCapped?: boolean | undefined
}

/**
 * A later page of the root thread can return a reply that was already fetched on expand, and
 * buildTree attaches one node per entry, so each id is kept once across both sources.
 */
export function combineCommentResults(
  served: CommentTreeViewModel['results'],
  extraComments: Post[],
): CommentTreeViewModel['results'] {
  const seenIds = new Set(served.map(r => r.id))
  return [
    ...served,
    ...extraComments.flatMap(c =>
      seenIds.has(c.id)
        ? []
        : [{ id: c.id, __entity_type: 'post' as const, ranking: 0, search_vector_ts: null }],
    ),
  ]
}

export function buildTree(
  results: Array<{ id: string }>,
  postsMap: Record<string, Post>,
): CommentTreeNode[] {
  const nodes: Record<string, CommentTreeNode> = {}
  const roots: CommentTreeNode[] = []

  for (const result of results) {
    const post = postsMap[result.id]
    if (!post) continue
    nodes[result.id] = { ...post, children: [] }
  }

  for (const result of results) {
    const node = nodes[result.id]
    if (!node) continue

    const parentId = node.parent_post_id
    if (parentId && nodes[parentId]) {
      nodes[parentId].children.push(node)
    } else {
      roots.push(node)
    }
  }

  return roots
}

export function buildCommentNodeData(
  comment: CommentTreeNode,
  options: {
    markdownToHtml: Record<string, string | null>
    electionsMap: Record<string, PostElection>
    electionVotesMap: Record<string, ElectionVote>
    postModerations?: Record<string, AgentModeration[]> | undefined
    moderationElections?: Record<string, AgentModerationElection> | undefined
    communityNamesMap?: Record<string, string> | undefined
    bookmarks?: Record<string, Record<string, boolean>> | undefined
    metrics?: Record<string, PostMetrics> | undefined
    savingIds?: Set<string> | undefined
  },
): CommentNodeData {
  const { children, ...post } = comment
  const moderations = options.postModerations?.[comment.id]
  const moderationElections = moderations
    ? moderations.reduce<Record<string, AgentModerationElection>>((acc, moderation) => {
        const election = options.moderationElections?.[moderation.id]
        if (election) acc[moderation.id] = election
        return acc
      }, {})
    : undefined
  const moderationElectionVotes = moderations
    ? moderations.reduce<Record<string, ElectionVote>>((acc, moderation) => {
        const vote = options.electionVotesMap[moderation.id]
        if (vote) acc[moderation.id] = vote
        return acc
      }, {})
    : undefined

  return {
    post,
    children: children.map(child => buildCommentNodeData(child, options)),
    html: options.markdownToHtml[comment.id] ?? null,
    election: options.electionsMap[comment.id],
    electionVote: options.electionVotesMap[comment.id],
    moderations,
    moderationElections,
    moderationElectionVotes,
    communityName: comment.community_id
      ? options.communityNamesMap?.[comment.community_id]
      : undefined,
    bookmarks: options.bookmarks?.[comment.id],
    isSaving: options.savingIds?.has(comment.id),
    childrenCount: options.metrics?.[comment.id]?.count.children,
    childrenCountCapped: options.metrics?.[comment.id]?.count_capped.children,
  }
}

export function buildQuoteMarkdown(
  comment: Post,
  rootPostType: string,
  rootPostId: string,
  rootPostSlug?: string | null,
): string {
  const text = comment.markdown ?? ''
  const rootPostPathId = rootPostSlug || rootPostId
  const permalink = `/${rootPostType}/${rootPostPathId}/comment/${comment.id}`
  const quoted = text
    .split('\n')
    .map(line => `> ${line}`)
    .join('\n')
  return `${quoted}\n\n[→ view comment](${permalink})\n\n`
}
