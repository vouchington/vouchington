import { SequentialSuspense } from '@/components/sequential-suspense'
import { observeSectionRequest, sectionError } from '@/components/shared/stream-section'
import { loadTopicResources, shouldStreamTopicRoute } from './topic-route-resources'
import { NewsHistoryProvider, NewsHistorySlot } from '@/components/news/news-history-slot'
import { EntityViewTracker } from '@/components/shared/entity-view-tracker'
import { headers } from 'next/headers'
import { notFound, permanentRedirect } from 'next/navigation'
import type { MessageKey } from '@ts-shared/ui-messages'
import { getTopic, getTopicFollowContext } from '@/lib/api/server'
import { createTopicPathname, topicHref } from '@/lib/links/entity-href'
import { getTopicTypeSlug, topicTypes, type TopicTypes } from '@/types/topics'
import { topicRouteConfigs } from '@/lib/route-configs'
import { getTopicDisplayName } from '@/lib/topics/display-name'
import { TopicDetailLayout } from './topic-detail-layout'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { sourceFeedNav } from '@/lib/navigation/intents/feed-type-nav'
import { SetNavIntent } from '@/lib/navigation/intents/nav-intent-provider'
import { RssFeedViewTracker } from '@/components/sources/rss-feed-view-tracker'
import TopicFollowContext from './topic-follow-context'
import { PageWithAside } from '@/components/page-with-aside'
import { TopicRouteAsides } from './topic-route-asides'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'

interface TopicRouteLayoutProps {
  id: string
  topicType: TopicTypes
  children: React.ReactNode
}
async function loadTopicRoute(id: string, topicType: TopicTypes) {
  const [topicData, currentUser, t, uiLocale, requestHeaders] = await Promise.all([
    getTopic(id),
    getCurrentUser(),
    getTranslations(),
    getResolvedUiLocale(),
    headers(),
  ])
  if (!topicData) {
    notFound()
  }

  const topic = topicData.topic
  if (topicData.topic_redirect) {
    const pathname = requestHeaders.get('x-pathname') ?? ''
    const search = requestHeaders.get('x-search') ?? ''
    const sourcePath = createTopicPathname({
      topic_type: topicData.topic_redirect.source_topic_type,
      id,
    })
    const suffix = pathname.startsWith(`${sourcePath}/`) ? pathname.slice(sourcePath.length) : ''
    const queryString = search ? `?${search}` : ''
    permanentRedirect(`${topicHref(topic)}${suffix}${queryString}`)
  }
  if (topic.topic_type !== topicType) {
    notFound()
  }
  return { topicData, currentUser, t, uiLocale, requestHeaders }
}

export async function TopicRouteLayout({ id, topicType, children }: TopicRouteLayoutProps) {
  const { topicData, currentUser, t, uiLocale, requestHeaders } = await loadTopicRoute(
    id,
    topicType,
  )
  const { topic } = topicData
  const isAdmin = currentUser?.roles.includes('administrator') ?? false
  // Topic detail omits the entire map when the viewer has no bookmarks.
  const isFollowing = currentUser ? topicData.bookmarks?.[topic.id]?.follow === true : undefined
  const stream = !!currentUser && shouldStreamTopicRoute(topic, requestHeaders.get('x-pathname'))
  // A nonempty panel changes the list's vertical position. Start it alongside
  // the feed reads so ordering the reveal costs as little as possible.
  const followContext = stream ? getTopicFollowContext(topic.id) : undefined
  if (followContext) observeSectionRequest(followContext, 'topic-follow-context')
  const {
    feeds,
    rssFeeds,
    ownRssFeedResult,
    canViewCrawlHistory,
    crawlAccess,
    sourceFollow,
    fediverseInstanceData,
  } = await loadTopicResources(topic.id, topicType, currentUser, stream)
  const firstRssFeed = rssFeeds?.results[0] ?? null
  const ownRssFeed = ownRssFeedResult?.results[0] ?? firstRssFeed
  const topicDisplayName = getTopicDisplayName(topic, t, {
    feedType: ownRssFeed?.topic?.id === topic.id ? ownRssFeed.feed_type : undefined,
  })
  const isFollowingRssFeed = firstRssFeed
    ? (rssFeeds?.bookmarks?.[firstRssFeed.id]?.follow ?? false)
    : undefined
  const isMuted = currentUser ? topicData.bookmarks?.[topic.id]?.mute === true : undefined
  const slugPlural = topicTypes[topicType]?.slugPlural ?? topicType
  const topicRouteConfig = (topicRouteConfigs as Record<string, { title: MessageKey } | undefined>)[
    slugPlural
  ]
  const topicTypeTitle = topicRouteConfig
    ? t(topicRouteConfig.title)
    : slugPlural.charAt(0).toUpperCase() + slugPlural.slice(1)
  const topicPath = topicHref({ topic_type: topicType, slug: topic.slug, id: topic.id })
  const rssNav =
    topicType === 'rss_feed' ? sourceFeedNav(ownRssFeedResult?.results[0], firstRssFeed) : null
  const intentOverridePath = `/${getTopicTypeSlug(topicType)}/${id}`
  const sourceRssFeedId = topicType === 'rss_feed' ? ownRssFeed?.id : undefined
  const breadcrumbItems = buildBreadcrumbsForPath(topicPath, {
    intentCrumbOverride: rssNav
      ? { name: t(rssNav.listTitleKey), path: rssNav.listPath }
      : undefined,
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: rssNav
      ? [{ name: topicDisplayName, path: topicPath }]
      : [
          { name: topicTypeTitle, path: topicRouteConfig ? `/${slugPlural}` : '/topics' },
          { name: topicDisplayName, path: topicPath },
        ],
  })
  return (
    <NewsHistoryProvider>
      <PageWithAside
        aside={
          <>
            <NewsHistorySlot />
            <TopicRouteAsides
              t={t}
              uiLocale={uiLocale}
              topicData={topicData}
              topicDisplayName={topicDisplayName}
              isAuthenticated={!!currentUser}
              isMuted={isMuted}
              firstRssFeed={stream ? null : firstRssFeed}
              rssFeeds={feeds}
              stream={stream}
            />
          </>
        }
      >
        <Breadcrumbs items={breadcrumbItems} />
        {rssNav && (
          <SetNavIntent
            intent={rssNav.intent}
            pathname={intentOverridePath}
          />
        )}
        <EntityViewTracker
          kind='topic'
          id={topic.id}
        />
        {sourceRssFeedId && <RssFeedViewTracker rssFeedId={sourceRssFeedId} />}
        <TopicDetailLayout
          topic={topic}
          metrics={topicData.topic_metrics}
          countsAreMinimum={topicData.counts_are_minimum}
          election={topicData.topic_election}
          electionVote={topicData.election_vote}
          topicType={getTopicTypeSlug(topicType)}
          isFollowing={isFollowing}
          isAuthenticated={!!currentUser}
          isAdmin={isAdmin}
          canViewCrawlHistory={canViewCrawlHistory}
          crawlAccess={crawlAccess}
          sectionError={sectionError(t)}
          sourceFollow={sourceFollow}
          rssFeedId={firstRssFeed?.id}
          isFollowingRssFeed={isFollowingRssFeed}
          displayName={topicDisplayName}
          sourceFeed={
            topicType === 'rss_feed' && ownRssFeed?.topic?.id === topic.id ? ownRssFeed : null
          }
          fediverseInstance={fediverseInstanceData?.fediverse_instance}
          hostnameElection={fediverseInstanceData?.hostname_election}
        >
          {stream ? (
            <SequentialSuspense>
              <TopicFollowContext
                id={topic.id}
                request={followContext}
              />
              {children}
            </SequentialSuspense>
          ) : (
            <>
              {currentUser && <TopicFollowContext id={topic.id} />}
              {children}
            </>
          )}
        </TopicDetailLayout>
      </PageWithAside>
    </NewsHistoryProvider>
  )
}
