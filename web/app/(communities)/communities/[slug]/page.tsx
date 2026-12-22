export const dynamic = 'force-dynamic'

import { Suspense, type ComponentProps } from 'react'
import * as Sentry from '@sentry/nextjs'
import { CommunityContributeActions } from '@/components/communities/community-contribute-actions'
import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { notFound, redirect } from 'next/navigation'
import { getCommunityDetail, getCommunityPosts, getMyContributionStatus } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { CommunityFeed } from '@/components/communities/community-feed'
import { getContributionWait } from '@/lib/api/contribution-limit-message'
import { PostFilters } from '@/components/posts/post-filters'
import { ListSearchError } from '@/components/shared/list-search-error'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createExcerpt } from '@vouchington/utils/seo-metadata'
import { createNoIndexMetadata, createPageMetadata } from '@/lib/seo/metadata'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { createCommunityPageSchema } from '@/lib/seo/structured-data'
import { postTimeRangeParams } from '@/lib/posts/time-range'
import { communityHref } from '@/lib/links/entity-href'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import type { Metadata } from 'next'

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

const VALID_SORTS = new Set(['hot', 'new'])

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const data = await getCommunityDetail(slug)
  if (!data || 'application' in data) return {}
  // Sitemap eligibility is public communities only; keep web indexability aligned.
  if (data.community.visibility !== 'public') return createNoIndexMetadata(data.community.name)
  return createPageMetadata({
    title: data.community.name,
    description: data.community.markdown ? createExcerpt(data.community.markdown) : undefined,
    path: communityHref(data.community),
    contentLanguage:
      data.community.default_language ?? data.community.lingua_rs_detected_language ?? undefined,
  })
}

const PENDING_APPLICATION_MESSAGE = (
  <p
    className='text-sm text-muted-foreground'
    data-pw='community-feed-application-pending'
  >
    Your application is pending review. You&apos;ll be able to view posts once approved.
  </p>
)

type ActionProps = Omit<ComponentProps<typeof CommunityContributeActions>, 'contributionWait'>

async function ContributionActions({
  request,
  actions,
}: {
  request: Promise<Awaited<ReturnType<typeof getMyContributionStatus>> | null>
  actions: ActionProps
}) {
  const status = await request
  const wait = getContributionWait(status, Date.now())
  const t = await getTranslations()
  return (
    <>
      <CommunityContributeActions
        {...actions}
        contributionWait={wait}
      />
      {status === null && (
        <p
          role='alert'
          className='text-sm text-destructive'
        >
          {t('extracted.app.error.somethingWentWrong_ab827e3f')}
        </p>
      )}
    </>
  )
}

export default async function CommunityPage({ params, searchParams }: PageProps) {
  const [{ slug }, resolvedSearchParams = {}] = await Promise.all([params, searchParams])
  const q = typeof resolvedSearchParams.q === 'string' ? resolvedSearchParams.q : undefined
  const requestedSort =
    typeof resolvedSearchParams.sort === 'string' ? resolvedSearchParams.sort : undefined
  const sort = requestedSort && VALID_SORTS.has(requestedSort) ? requestedSort : 'new'
  const [communityData, currentUser, t] = await Promise.all([
    getCommunityDetail(slug),
    getCurrentUser(),
    getTranslations(),
  ])

  if (communityData && 'application' in communityData) {
    redirect(`${communityHref({ slug })}/apply`)
  }

  if (!communityData) {
    notFound()
  }

  if (communityData.has_pending_application) {
    return PENDING_APPLICATION_MESSAGE
  }

  const nextPageParams = {
    limit: 25,
    sort,
    ...postTimeRangeParams(resolvedSearchParams.time_range),
    ...(q ? { q } : {}),
  }
  const { community } = communityData
  const membership = communityData.membership
  const canCreatePost =
    community.archived_at == null && membership != null && membership.removed_at == null
  const postsRequest = getCommunityPosts(slug, { searchParams: nextPageParams }).catch(
    (err: unknown) => {
      const message = getListSearchErrorMessage(err)
      if (!message) throw err
      return { error: message }
    },
  )
  if (currentUser) observeSectionRequest(postsRequest, 'community-posts')
  const contributionRequest =
    canCreatePost && currentUser
      ? getMyContributionStatus({ action: 'discussion' }).catch((err: unknown) => {
          Sentry.captureException(err, { tags: { context: 'community-contribution' } })
          return null
        })
      : null
  const actions = {
    communitySlug: community.slug,
    allowReviewPosts: community.should_allow_review_posts ?? false,
    allowExperiencePosts: community.should_allow_experience_posts ?? false,
  }
  const contributeActions = contributionRequest && (
    <Suspense
      fallback={
        <CommunityContributeActions
          {...actions}
          contributionWait={null}
        />
      }
    >
      <ContributionActions
        request={contributionRequest}
        actions={actions}
      />
    </Suspense>
  )
  const posts = await renderStreamedSection(!!currentUser, postsRequest, t, result =>
    isListSearchErrorResult(result) ? (
      <ListSearchError
        t={t}
        message={result.error}
      />
    ) : (
      <CommunityFeed
        data={result}
        communitySlug={community.slug}
        contributeActions={contributeActions}
        nextPageParams={nextPageParams}
      />
    ),
  )
  const breadcrumbItems = buildBreadcrumbsForPath(communityHref(community), {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [
      { nameKey: 'extracted.intents.productSocial.communities_c864f329', path: '/communities' },
      { name: community.name, path: communityHref(community) },
    ],
  })

  return (
    <>
      <AnonymousStructuredDataScript
        data={createCommunityPageSchema({
          name: community.name,
          description: community.markdown ? createExcerpt(community.markdown) : undefined,
          path: communityHref(community),
        })}
      />
      {breadcrumbItems.length > 0 && (
        <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
      )}
      <div className='space-y-4'>
        <PostFilters
          defaultSort='new'
          enableRelevanceSort={false}
          showTimeRange
        />
        {posts}
      </div>
    </>
  )
}
