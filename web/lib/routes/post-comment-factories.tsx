import { renderPostComments, startPostComments } from './post-comments-section'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { foldedCommentIds, omitFoldedQuotes } from '@/components/comments/comment-quotes'
import { CommentPermalink } from '@/components/comments/comment-permalink'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { getPostAncestors } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { canCurrentUserSeeDownvotes } from '@/lib/permissions/can-see-downvotes'
import { isIndexableForSeo } from '@/lib/seo/indexability'
import { createExcerpt } from '@vouchington/utils/seo-metadata'
import { createNoIndexMetadata, createPageMetadata } from '@/lib/seo/metadata'
import { buildCommentsForSchema, buildInteractionStats } from '@/lib/seo/post-schema-helpers'
import { createPostSchema } from '@/lib/seo/post-schema'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { communityHref, userHref } from '@/lib/links/entity-href'
import { getCommentPageTitle } from '@/lib/comment-page-title'
import { getPostPath } from '@/lib/post-helpers'
import { getPostTitle } from '@/lib/post-title'
import {
  contentLanguageOf,
  getEffectiveContentLanguage,
} from '@ts-shared/languages/content-languages'
import type { Post, PostType } from '@/types/posts'
import type { PostsResponseBody } from '@/types/api-responses'

interface CommentPageProps {
  params: Promise<{ id: string; commentId: string }>
}

function resolvePermalink(data: PostsResponseBody, requestedId: string) {
  const rootId = data.results[0]?.id
  const rootPost = rootId ? data.posts[rootId] : undefined
  // The initial page ends with the target. A lone root only matches its own ID.
  const commentId = data.results.length > 1 ? (data.results.at(-1)?.id ?? requestedId) : requestedId
  return { rootPost, commentId, targetPost: data.posts[commentId] }
}

function getVoteScoreNetFromData(data: PostsResponseBody, post: Post): number | null {
  const election = data.post_elections?.[post.id]
  if (!election) return null
  return election.votes_count_up - election.votes_count_down
}

export function createCommentPermalinkPage(postType: PostType, slug: string) {
  async function generateMetadata({ params }: CommentPageProps): Promise<Metadata> {
    const { commentId: requestedId } = await params
    try {
      const [ancestors, t] = await Promise.all([
        getPostAncestors(requestedId, { limit: 5 }),
        getTranslations(),
      ])
      const { rootPost, commentId, targetPost } = resolvePermalink(ancestors, requestedId)
      if (rootPost?.post_type !== postType || !targetPost) return createNoIndexMetadata()

      const voteScoreNet = getVoteScoreNetFromData(ancestors, rootPost)
      const isRestrictedAudience =
        rootPost.privacy !== 'public' || rootPost.broadcast !== 'everyone'

      const rootPostPath = getPostPath(slug, rootPost)
      const targetAuthorName =
        targetPost.created_by?.display_account?.name || targetPost.created_by?.username
      return createPageMetadata({
        title: getCommentPageTitle(rootPost, t),
        description: targetPost.comment_fold_reason
          ? getCommentPageTitle(rootPost, t)
          : createExcerpt(
              omitFoldedQuotes(
                ancestors.markdown_to_html?.[commentId] ?? targetPost.markdown ?? rootPost.markdown,
                foldedCommentIds(ancestors.posts),
              ),
            ),
        path: `${rootPostPath}/comment/${commentId}`,
        noIndex:
          isRestrictedAudience ||
          voteScoreNet === null ||
          !isIndexableForSeo(voteScoreNet) ||
          !!rootPost.archived_at,
        type: 'article',
        publishedTime: targetPost.created_at,
        modifiedTime: targetPost.updated_at,
        authors: targetAuthorName ? [targetAuthorName] : undefined,
        contentLanguage: getEffectiveContentLanguage({
          declaredLanguage: targetPost.declared_language,
          detectedLanguage: targetPost.lingua_rs_detected_language,
        }),
      })
    } catch {
      return createNoIndexMetadata()
    }
  }

  async function CommentPermalinkRoutePage({ params }: CommentPageProps) {
    const { commentId: requestedId } = await params

    const emptyDescendants: PostsResponseBody = {
      results: [],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      posts: {},
      posts_metrics: {},
      post_elections: {},
      markdown_to_html: {},
    }

    const comments = startPostComments(requestedId)
    const [ancestors, currentUser, t] = await Promise.all([
      getPostAncestors(requestedId, { limit: 5 }).catch(() => null),
      getCurrentUser(),
      getTranslations(),
    ])

    if (!ancestors) notFound()
    const { rootPost, commentId, targetPost } = resolvePermalink(ancestors, requestedId)
    if (rootPost?.post_type !== postType || !targetPost) notFound()

    const descendants = currentUser ? null : await comments.catch(() => emptyDescendants)
    const targetHtml = ancestors.markdown_to_html?.[commentId] ?? ''
    const rootPostPath = getPostPath(slug, rootPost)
    const canonicalPath = `${rootPostPath}/comment/${commentId}`
    const rootCommunity = rootPost.community_id
      ? (ancestors.communities?.[rootPost.community_id] ?? rootPost.community)
      : null

    // Community posts root at the community crumb (not the Posts intent).
    const breadcrumbItems = buildBreadcrumbsForPath(canonicalPath, {
      intentCrumbOverride: rootCommunity
        ? { name: rootCommunity.name, path: communityHref(rootCommunity) }
        : undefined,
      isAuthenticated: !!currentUser,
      userRoles: currentUser?.roles ?? [],
      tail: [
        {
          name: getPostTitle(rootPost, t),
          path: rootPostPath,
        },
        { name: t('shared.postType.comment'), path: canonicalPath },
      ],
    })

    const author =
      (!targetPost.is_anonymous && targetPost.created_by) ||
      (!rootPost.is_anonymous && rootPost.created_by) ||
      undefined
    const authorName = author?.display_account?.name || author?.username || undefined

    return (
      <div className='space-y-6'>
        <AnonymousStructuredDataScript
          data={createPostSchema({
            kind: 'comment',
            title: getCommentPageTitle(rootPost, t),
            description: createExcerpt(targetHtml || targetPost.markdown || rootPost.markdown),
            path: canonicalPath,
            createdAt: targetPost.created_at,
            updatedAt: targetPost.updated_at,
            authorName,
            authorUrl: author ? userHref(author) : undefined,
            comments: descendants ? buildCommentsForSchema(descendants) : undefined,
            inLanguage: contentLanguageOf(targetPost),
            interactionStats: buildInteractionStats(
              ancestors.post_elections?.[targetPost.id],
              ancestors.posts_metrics?.[targetPost.id],
            ),
          })}
        />
        {breadcrumbItems.length > 0 && (
          <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
        )}
        <Breadcrumbs items={breadcrumbItems} />

        <CommentPermalink
          targetCommentId={commentId}
          rootPostId={rootPost.id}
          rootPostType={slug}
          rootPost={rootPost}
          ancestors={ancestors}
          descendants={descendants}
          streamedReplies={
            currentUser
              ? await renderPostComments(commentId, comments, rootPost, slug, currentUser, t)
              : null
          }
          isAdmin={currentUser?.roles.includes('administrator') ?? false}
          hideDownCount={!canCurrentUserSeeDownvotes(currentUser)}
          t={t}
        />
      </div>
    )
  }

  return { generateMetadata, default: CommentPermalinkRoutePage }
}
