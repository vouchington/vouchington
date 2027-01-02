import { getPostTitle } from '@/lib/post-title'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { PostDetail } from '@/components/posts/post-detail'
import { PostDetailAside } from '@/components/posts/post-detail-aside'
import { PostDetailTabs } from '@/components/posts/post-detail-tabs'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { ManageTagsTabs } from '@/components/tags/manage-tags-tabs'
import { AsideColumn } from '@/components/aside-column'
import { AsideDrawer } from '@/components/aside-drawer'
import { ContentContainer } from '@/components/layout/content-container'
import { postTagTabs } from '@/components/tags/tag-relation-configs'
import { getPostPath } from '@/lib/post-helpers'
import type { getTranslations } from '@/lib/i18n/get-translations'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { communityHref } from '@/lib/links/entity-href'
import type { PostResponseBody } from '@/types/api-responses'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'

interface ManagePostTagsProps {
  t: Awaited<ReturnType<typeof getTranslations>>
  postData: PostResponseBody
  hideDownCount: boolean
  slug: string
  objectType: string
}

export function ManagePostTags({
  t,
  postData,
  hideDownCount,
  slug,
  objectType,
}: ManagePostTagsProps) {
  const post = postData.post
  const postPath = getPostPath(slug, post)
  const postCommunity = post.community_id
    ? (postData.communities?.[post.community_id] ?? post.community ?? null)
    : null
  const breadcrumbItems = buildBreadcrumbsForPath(postPath, {
    isAuthenticated: true,
    tail: [
      { name: getPostTitle(post, t), path: postPath },
      { name: t('shared.crumb.tags'), path: `${postPath}/manage-tags/${objectType}` },
    ],
    ...(postCommunity
      ? { intentCrumbOverride: { name: postCommunity.name, path: communityHref(postCommunity) } }
      : {}),
  })

  const postIdOrSlug = post.slug ?? post.id

  return (
    <>
      <AsideDrawer showFooter>
        <PostDetailAside
          t={t}
          post={post}
          authorAside={postData.author_aside ?? null}
          hackerNewsReferences={postData.post_hacker_news_references?.[post.id]}
          communityReviewState={postData.community_review_state}
        />
      </AsideDrawer>
      <ContentContainer
        className='flex flex-col lg:flex-row'
        data-pw='manage-post-tags-content'
      >
        <div className='min-w-0 flex-1'>
          <div className='space-y-4'>
            <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
            <Breadcrumbs items={breadcrumbItems} />
            <PostDetail
              post={post}
              hideProofControls
              election={postData.post_election}
              existingVoteChoice={
                postData.election_vote?.choice as
                  | import('@/lib/api/client/elections').SentimentChoice
                  | undefined
              }
              html={postData.html}
              hideDownCount={hideDownCount}
              communityReviewState={postData.community_review_state}
            />
            <PostDetailTabs
              activeTab='manage-tags'
              commentCount={
                postData.community_review_state
                  ? null
                  : (postData.post_metrics?.count.descendants ?? 0)
              }
              commentCountCapped={postData.post_metrics?.count_capped.descendants ?? false}
              postType={slug}
              postId={postIdOrSlug}
              isAuthenticated
              activeTag={objectType}
            />
            <ManageTagsTabs
              entityType='post'
              entityId={post.id}
              tabs={postTagTabs}
              activeTab={objectType}
              showVoting={!postData.community_review_state}
            />
          </div>
        </div>
        <AsideColumn showFooter>
          <PostDetailAside
            t={t}
            post={post}
            authorAside={postData.author_aside ?? null}
            hackerNewsReferences={postData.post_hacker_news_references?.[post.id]}
            communityReviewState={postData.community_review_state}
          />
        </AsideColumn>
      </ContentContainer>
    </>
  )
}
