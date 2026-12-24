import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getEntityRelations } from '@/lib/api/server'
import { PostRelatedPostsAsideContent } from './post-related-posts-aside-content'
import { PostRelatedPostsAsideStreaming } from './post-related-posts-aside-streaming'
import { renderAuthGatedStreaming } from './render-auth-gated-streaming'
import { getTranslations } from '@/lib/i18n/get-translations'
import type { Post } from '@/types/posts'
import { pageHasContinuation } from '@vouchington/api-client'
import { TAG_ASIDE_SEARCH_PARAMS } from './tag-relation-configs'

interface PostRelatedPostsAsideProps {
  post: Post
  /** Whether a signed-in viewer may vote on the relations. */
  showVoting?: boolean
}

export async function PostRelatedPostsAside({
  post,
  showVoting = true,
}: PostRelatedPostsAsideProps) {
  const [currentUser, t] = await Promise.all([getCurrentUser(), getTranslations()])
  const responsePromise = getEntityRelations('post', post.id, 'related', 'post', {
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
        <PostRelatedPostsAsideContent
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
      <PostRelatedPostsAsideStreaming
        post={post}
        responsePromise={responsePromise}
        showVoting={showVoting}
      />
    ),
  })
}
