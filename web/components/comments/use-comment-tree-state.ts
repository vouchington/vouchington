'use client'

import { useMemo, useRef, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { buildCommentNodeData, combineCommentResults } from './comment-tree-utils'
import { fetchPostDescendants } from '@/lib/api/client/posts'
import { useCommentCollapse } from './use-comment-collapse'
import { sortCommentTree } from './sort-comment-tree'
import { previewMarkdown } from '@/lib/api/client/markdown'
import type { CommentTreeViewModel } from './comment-tree-view-model'
import { EMPTY_SIDECARS, mergeCommentSidecars, type Sidecars } from './comment-tree-sidecars'
import type { Post } from '@/types/posts'

const EMPTY_POSTS_MAP: Record<string, Post> = {}

interface UseCommentTreeStateOptions {
  currentUserId: string | null
  data: CommentTreeViewModel
  isAdmin: boolean
  rootPostId: string
}

export function useCommentTreeState({
  currentUserId,
  data,
  isAdmin,
  rootPostId,
}: UseCommentTreeStateOptions) {
  const postsMap = data.posts ?? EMPTY_POSTS_MAP
  const [extraComments, setExtraComments] = useState<Post[]>([])
  const [extraMarkdownToHtml, setExtraMarkdownToHtml] = useState<Record<string, string | null>>({})
  const [extra, setExtra] = useState<Sidecars>(EMPTY_SIDECARS)
  const [moreAfter, setMoreAfter] = useState<Record<string, string>>({})
  const [replyToId, setReplyToId] = useState<string | null>(null)
  const [sort, setSort] = useState<'new' | 'best'>('new')
  const [quoteMarkdown, setQuoteMarkdown] = useState<string>('')
  const requestedReplies = useRef(new Set<string>())
  const collapsedHere = useRef(new Set<string>())
  const merged = mergeCommentSidecars(data, extra)
  const electionsMap = merged.post_elections
  const electionVotesMap = merged.election_votes

  const allResults = combineCommentResults(data.results, extraComments)

  const mergedPostsMap = useMemo(
    () => ({
      ...postsMap,
      ...Object.fromEntries(extraComments.map(c => [c.id, c])),
    }),
    [extraComments, postsMap],
  )

  const { bookmarks, posts_metrics: metrics } = merged

  async function loadReplies(id: string, after?: string) {
    try {
      const page = await fetchPostDescendants(id, after ? { after } : undefined)
      setExtraComments(prev => {
        const known = new Set(prev.map(c => c.id))
        return [...prev, ...page.results.flatMap(r => (known.has(r.id) ? [] : [page.posts[r.id]!]))]
      })
      setExtraMarkdownToHtml(prev => ({ ...prev, ...page.markdown_to_html }))
      setExtra(prev => mergeCommentSidecars(prev, page))
      setMoreAfter(prev => {
        const { [id]: _drop, ...rest } = prev
        return page.page_info.has_next_page && page.page_info.end_cursor
          ? { ...rest, [id]: page.page_info.end_cursor }
          : rest
      })
    } catch (err) {
      requestedReplies.current.delete(id)
      Sentry.captureException(err)
    }
  }

  const collapse = useCommentCollapse({
    currentUserId,
    rootPostId,
    mergedPostsMap,
    serverHidden: id => bookmarks[id]?.hide === true,
    onExpand: id => {
      // The server walk stops at a comment the viewer hid, so its replies load when it opens.
      // A comment collapsed in this session may have had only some replies loaded: later root
      // pages skipped the rest once the hide was saved, so it fetches once on reopen (ids dedupe).
      const loaded = Object.values(mergedPostsMap).some(post => post.parent_post_id === id)
      // Not gated on count.children: it counts public direct replies only, so it misses the
      // viewer's own uncleared replies and placeholders that lead to a valid reply.
      if ((loaded && !collapsedHere.current.has(id)) || requestedReplies.current.has(id)) return
      requestedReplies.current.add(id)
      void loadReplies(id)
    },
  })

  const markdownToHtml = { ...data.markdown_to_html, ...extraMarkdownToHtml }
  const sortedTree = sortCommentTree(allResults, mergedPostsMap, electionsMap, sort)
  const commentNodes = sortedTree.map(comment =>
    buildCommentNodeData(comment, {
      electionVotesMap,
      electionsMap,
      markdownToHtml,
      moderationElections: isAdmin ? merged.agent_moderation_elections : undefined,
      postModerations: isAdmin ? merged.post_moderations : undefined,
      bookmarks,
      metrics,
    }),
  )

  function handleCommentAdded(_parentId: string, comment: Post, renderedHtml?: string) {
    // An expand fetch that was in flight when the viewer replied may already hold this comment.
    setExtraComments(prev => (prev.some(c => c.id === comment.id) ? prev : [...prev, comment]))
    if (renderedHtml !== undefined) {
      setExtraMarkdownToHtml(prev => ({ ...prev, [comment.id]: renderedHtml }))
      return
    }
    if (comment.markdown) {
      previewMarkdown(comment.markdown)
        .then(({ html }) => {
          // An edit saved while this was pending has already stored something newer.
          setExtraMarkdownToHtml(prev =>
            comment.id in prev ? prev : { ...prev, [comment.id]: html },
          )
        })
        .catch(Sentry.captureException)
    }
  }

  /**
   * Updates only comments added or loaded here. For the ones the page was served with, a lock
   * refreshes the first page; an edit or delete lasts only while the comment stays mounted.
   */
  function handleCommentChanged(id: string, changes: Partial<Post>, html?: string | null) {
    if (!extraComments.some(c => c.id === id)) return
    setExtraComments(prev => prev.map(c => (c.id === id ? { ...c, ...changes } : c)))
    if (html !== undefined) setExtraMarkdownToHtml(prev => ({ ...prev, [id]: html }))
  }

  return {
    collapsedIds: collapse.collapsedIds,
    commentNodes,
    handleCommentAdded,
    handleCommentChanged,
    handleToggleCollapse: (id: string) => {
      // Only a saved hide changes what later root pages return; signed-out collapse is local.
      if (currentUserId !== null && !collapse.collapsedIds.has(id)) collapsedHere.current.add(id)
      collapse.toggle(id)
    },
    handleLoadMoreReplies: (id: string) => loadReplies(id, moreAfter[id]),
    moreRepliesIds: new Set(Object.keys(moreAfter)),
    quoteMarkdown,
    replyToId,
    setQuoteMarkdown,
    setReplyToId,
    setSort,
    sort,
  }
}
