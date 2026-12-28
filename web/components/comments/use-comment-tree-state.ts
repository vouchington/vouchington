'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import * as Sentry from '@sentry/nextjs'
import { buildCommentNodeData, combineCommentResults } from './comment-tree-utils'
import { fetchPostDescendants } from '@/lib/api/client/posts'
import { useCommentCollapse } from './use-comment-collapse'
import { sortCommentTree } from './sort-comment-tree'
import { rememberReplyPosition, restoreReplyPositions } from './reply-positions'
import {
  applyCommentChange,
  applyEditPreview,
  applyHeldSaves,
  holdCommentChange,
  type CommentChange,
  type HeldCommentChange,
} from './comment-changes'
import {
  addLoadedComments,
  applyReplyPreview,
  localCommentCopies,
  newestCommentCopy,
  type LoadedComment,
} from './comment-copies'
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
  const { refresh } = useRouter()
  const postsMap = data.posts ?? EMPTY_POSTS_MAP
  const [loadedComments, setLoadedComments] = useState<LoadedComment[]>([])
  const [held, setHeld] = useState<Record<string, HeldCommentChange>>({})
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

  const loadedById = localCommentCopies(loadedComments, held, postsMap)
  const extraComments = Array.from(loadedById.values(), copy => copy.post)
  const allResults = restoreReplyPositions(
    combineCommentResults(data.results, extraComments),
    held,
    postsMap,
  )

  const mergedPostsMap: Record<string, Post> = {}
  const markdownToHtml: Record<string, string | null> = {}
  const serverPosts = new Map<string, Post>()
  for (const id of new Set([...Object.keys(postsMap), ...loadedById.keys()])) {
    const server = newestCommentCopy(postsMap[id], data.markdown_to_html?.[id], loadedById.get(id))!
    const shown = applyCommentChange(server.post, server.html, held[id] ?? {})
    serverPosts.set(id, server.post)
    mergedPostsMap[id] = shown.post
    markdownToHtml[id] = shown.html
  }

  const { posts_metrics: metrics } = merged
  const bookmarks = applyHeldSaves(merged.bookmarks, held)
  const savingIds = new Set(Object.keys(held).filter(id => held[id]!.isSaving))

  async function loadReplies(id: string, after?: string) {
    try {
      const page = await fetchPostDescendants(id, after ? { after } : undefined)
      const incoming = page.results.map(r => ({
        post: page.posts[r.id]!,
        html: page.markdown_to_html?.[r.id],
        over: postsMap[r.id],
      }))
      setLoadedComments(prev => addLoadedComments(prev, incoming))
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
      savingIds,
    }),
  )

  function handleCommentAdded(_parentId: string, comment: Post, renderedHtml?: string) {
    // An expand fetch that was in flight when the viewer replied may already hold this comment.
    const added = { post: comment, html: renderedHtml, over: postsMap[comment.id] }
    setLoadedComments(prev => (prev.some(c => c.post.id === comment.id) ? prev : [...prev, added]))
    // A refresh started before this submission can replace the tab's local increment.
    // Read the published total again after the write, just as we do for deletion.
    if (comment.clearance_status === 'approved') refresh()
    if (renderedHtml === undefined && comment.markdown) {
      previewMarkdown(comment.markdown)
        .then(({ html }) => {
          setLoadedComments(prev => applyReplyPreview(prev, comment.id, html))
        })
        .catch(Sentry.captureException)
    }
  }

  function handleCommentChanged(id: string, change: CommentChange) {
    const server = serverPosts.get(id)!
    setHeld(prev => {
      const next = { ...prev, [id]: holdCommentChange(prev[id] ?? {}, change, server) }
      return change.kind === 'deleted'
        ? rememberReplyPosition(next, server, allResults, mergedPostsMap)
        : next
    })
    // A later page or expanded subtree can include a reply approved after the tab's
    // snapshot. Its creation time cannot tell us whether the total included it.
    if (change.kind === 'deleted' && server.clearance_status === 'approved') refresh()
    if (change.kind !== 'edited') return
    previewMarkdown(change.post.markdown ?? '')
      .then(({ html }) => {
        setHeld(prev => applyEditPreview(prev, id, change.post, html))
      })
      .catch(Sentry.captureException)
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
