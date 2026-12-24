'use client'

import { use } from 'react'
import { PostRelatedUrlsAsideContent } from './post-related-urls-aside-content'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Post } from '@/types/posts'
import type { EntityRelationsResponse } from '@/lib/api/entity-relations'

interface PostRelatedUrlsAsideStreamingProps {
  post: Post
  responsePromise: Promise<EntityRelationsResponse>
  showVoting?: boolean
}

export function PostRelatedUrlsAsideStreaming({
  post,
  responsePromise,
  showVoting,
}: PostRelatedUrlsAsideStreamingProps) {
  const t = useTranslations()
  const response = use(responsePromise)
  const { results, entity_relations, election_votes } = response
  const relations = results.flatMap(r => {
    const rel = entity_relations[r.id]
    return rel ? [rel] : []
  })
  if (relations.length === 0) return null
  return (
    <PostRelatedUrlsAsideContent
      post={post}
      relations={relations}
      t={t}
      electionVotes={election_votes}
      showManageButton
      showVoting={showVoting}
      isAuthenticated
    />
  )
}
