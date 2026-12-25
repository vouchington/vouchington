import type { Post } from '@/types/posts'
import type { CommentNodeData } from './comment-tree-utils'

export interface CommentNodeProps {
  node: CommentNodeData
  depth: number
  rootPostId: string
  rootPostSlug?: string | null
  rootPostType: string
  collapsedIds: Set<string>
  replyToId: string | null
  quoteMarkdown: string
  onToggleCollapse: (id: string) => void
  onToggleReply: (id: string | null) => void
  onCommentAdded: (parentId: string, comment: Post, html?: string) => void
  /** `html` is left out when the rendered text did not change. */
  onCommentChanged: (id: string, changes: Partial<Post>, html?: string | null) => void
  onQuote: (comment: Post) => void
  isAdmin: boolean
  isThreadLocked: boolean
  hideDownCount?: boolean
  /** Comments whose reply list continues past the loaded page. */
  moreRepliesIds?: Set<string> | undefined
  onLoadMoreReplies?: ((id: string) => void) | undefined
}
