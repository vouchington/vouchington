import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getEntityRelations } from '@/lib/api/server'
import { PostRelatedUrlsAsideContent } from './post-related-urls-aside-content'
import { PostRelatedUrlsAsideStreaming } from './post-related-urls-aside-streaming'
import { renderAuthGatedStreaming } from './render-auth-gated-streaming'
import { getTranslations } from '@/lib/i18n/get-translations'
import type { Post } from '@/types/posts'
import { POST_RELATED_URL_SUMMARY_SEARCH_PARAMS } from './tag-relation-configs'

interface PostRelatedUrlsAsideProps {
  post: Post
  /** Whether a signed-in viewer may vote on the relations. */
  showVoting?: boolean
}

export async function PostRelatedUrlsAside({ post, showVoting = true }: PostRelatedUrlsAsideProps) {
  const [currentUser, t] = await Promise.all([getCurrentUser(), getTranslations()])
  const responsePromise = getEntityRelations('post', post.id, 'related', 'url', {
    searchParams: POST_RELATED_URL_SUMMARY_SEARCH_PARAMS,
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
      if (relations.length === 0) return null
      return (
        <PostRelatedUrlsAsideContent
          post={post}
          relations={relations}
          t={t}
          showManageButton={false}
          showVoting={false}
        />
      )
    },
    renderStreaming: (
      <PostRelatedUrlsAsideStreaming
        post={post}
        responsePromise={responsePromise}
        showVoting={showVoting}
      />
    ),
  })
}
