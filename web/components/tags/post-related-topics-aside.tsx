import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getEntityRelations } from '@/lib/api/server'
import { PostRelatedTopicsAsideContent } from './post-related-topics-aside-content'
import { PostRelatedTopicsAsideStreaming } from './post-related-topics-aside-streaming'
import { renderAuthGatedStreaming } from './render-auth-gated-streaming'
import { getTranslations } from '@/lib/i18n/get-translations'
import type { Post } from '@/types/posts'
import { pageHasContinuation } from '@vouchington/api-client'
import { TAG_ASIDE_SEARCH_PARAMS } from './tag-relation-configs'

interface PostRelatedTopicsAsideProps {
  post: Post
  /** Whether a signed-in viewer may vote on the relations. */
  showVoting?: boolean
}

export async function PostRelatedTopicsAside({
  post,
  showVoting = true,
}: PostRelatedTopicsAsideProps) {
  const [currentUser, t] = await Promise.all([getCurrentUser(), getTranslations()])
  const responsePromise = getEntityRelations('post', post.id, 'category', 'topic', {
    searchParams: TAG_ASIDE_SEARCH_PARAMS,
  })

  return renderAuthGatedStreaming({
    optional: true,
    suspense: 'parent',
    isAuthenticated: currentUser !== null,
    dataPromise: responsePromise,
    renderLoggedOut: response => {
      const { results, entity_relations } = response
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
          showManageButton={false}
          showVoting={false}
          response={response}
        />
      )
    },
    renderStreaming: (
      <PostRelatedTopicsAsideStreaming
        post={post}
        responsePromise={responsePromise}
        showVoting={showVoting}
      />
    ),
  })
}
