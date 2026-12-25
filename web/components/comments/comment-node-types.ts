import type { Post } from '@/types/posts'
import type { CommentNodeData } from './comment-tree-utils'
import type { CommentChange } from './comment-changes'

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
  onCommentChanged: (id: string, change: CommentChange) => void
  onQuote: (comment: Post) => void
  isAdmin: boolean
  isThreadLocked: boolean
  hideDownCount?: boolean
  /** Comments whose reply list continues past the loaded page. */
  moreRepliesIds?: Set<string> | undefined
  onLoadMoreReplies?: ((id: string) => void) | undefined
}
