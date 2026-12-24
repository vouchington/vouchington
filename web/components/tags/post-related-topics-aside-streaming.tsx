'use client'

import { use } from 'react'
import { PostRelatedTopicsAsideContent } from './post-related-topics-aside-content'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Post } from '@/types/posts'
import type { EntityRelationsResponse } from '@/lib/api/entity-relations'
import { pageHasContinuation } from '@vouchington/api-client'

interface PostRelatedTopicsAsideStreamingProps {
  post: Post
  responsePromise: Promise<EntityRelationsResponse>
  showVoting?: boolean
}

export function PostRelatedTopicsAsideStreaming({
  post,
  responsePromise,
  showVoting,
}: PostRelatedTopicsAsideStreamingProps) {
  const t = useTranslations()
  const response = use(responsePromise)
  const { results, entity_relations, election_votes } = response
  const relations = results.flatMap(r => {
    const rel = entity_relations[r.id]
    return rel ? [rel] : []
  })
  if (relations.length === 0 && !pageHasContinuation(response.page_info)) return null
  return (
    <PostRelatedTopicsAsideContent
      post={post}
      relations={relations}
      t={t}
      electionVotes={election_votes}
      response={response}
      showManageButton
      showVoting={showVoting}
      isAuthenticated
    />
  )
}
