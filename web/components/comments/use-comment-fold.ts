'use client'
import { createContext, useContext } from 'react'
import type { Post } from '@/types/posts'
interface Reveals {
  folded: readonly string[]
  ids: ReadonlySet<string>
  show: (id: string) => void
}
export const RevealContext = createContext<Reveals | null>(null)

export function useCommentFold(post: Pick<Post, 'id' | 'comment_fold_reason' | 'is_anonymous'>) {
  const reveals = useContext(RevealContext)
  const reason = !post.is_anonymous && !reveals?.ids.has(post.id) && post.comment_fold_reason
  return { reason, folded: reveals?.folded ?? [], show: () => reveals?.show(post.id) }
}
