import dynamic from 'next/dynamic'
import { TopicRelatedTopicsAside } from '@/components/tags/topic-related-topics-aside'
import { TopicCommunitiesAside } from './topic-communities-aside'
import { TopicFaqPostsAside } from '@/components/tags/topic-faq-posts-aside'
import { TopicPublisherTypesAside } from '@/components/tags/topic-publisher-types-aside'
import { TopicCategoryTagsAside } from '@/components/tags/topic-category-tags-aside'
import { TopicUrlTagAside } from '@/components/tags/topic-url-tag-aside'
import { ReferralLinksAside } from '@/components/referral-links/referral-links-aside'
import { ReferralLinksAsideWrapper } from '@/components/referral-links/referral-links-aside-wrapper'
import { ReferralCtaAside } from '@/components/referral-cta-aside'
import { TopicRouteSources } from './topic-route-sources'
import { TopicDescriptionAside } from './topic-description-aside'
import { SequentialAsideSuspense } from '@/components/asides/sequential-aside-suspense'
import { PodcastShowMetadataAside } from '@/components/podcasts/podcast-show-metadata-aside'
import type { getTranslations } from '@/lib/i18n/get-translations'
import type { RssFeedsListResponseBody, TopicResponseBody } from '@/types/api-responses'
import type { TopicActionsAside as TopicActionsAsideComponent } from './topic-actions-aside'
const TopicActionsAside = dynamic<Parameters<typeof TopicActionsAsideComponent>[0]>(() =>
  import('./topic-actions-aside').then(mod => mod.TopicActionsAside),
)

interface TopicRouteAsidesProps {
  t: Awaited<ReturnType<typeof getTranslations>>
  uiLocale: string
  topicData: TopicResponseBody
  topicDisplayName: string
  isAuthenticated: boolean
  isMuted: boolean | undefined
  firstRssFeed: RssFeedsListResponseBody['results'][number] | null
  stream: boolean
  rssFeeds: Promise<RssFeedsListResponseBody>
}

export function TopicRouteAsides({
  t,
  uiLocale,
  topicData,
  topicDisplayName,
  isAuthenticated,
  isMuted,
  firstRssFeed,
  stream,
  rssFeeds,
}: TopicRouteAsidesProps) {
  const topic = topicData.topic
  const streamPodcast = stream && topic.topic_type === 'rss_feed'

  return (
    <>
      <TopicDescriptionAside
        t={t}
        uiLocale={uiLocale}
        html={topicData.html}
        topicName={topicDisplayName}
        contentUpdate={topicData.topic_content_update}
        contentLanguage={topic.lingua_rs_detected_language}
      />
      {!streamPodcast && (
        <>
          {firstRssFeed?.feed_type === 'podcast' && firstRssFeed.topic.id === topic.id && (
            <PodcastShowMetadataAside
              t={t}
              feed={firstRssFeed}
            />
          )}
          <ReferralCtaAside />
        </>
      )}
      <SequentialAsideSuspense showSkeleton={!stream}>
        {streamPodcast && (
          <TopicPodcastMetadata
            t={t}
            rssFeeds={rssFeeds}
            topicId={topic.id}
          />
        )}
        {streamPodcast && <ReferralCtaAside />}
        <TopicRouteSources
          t={t}
          stream={stream}
          rssFeeds={rssFeeds}
          topicId={topic.id}
        />
        <TopicActionsAside
          topicId={topic.id}
          topicType={topic.topic_type}
          topicSlug={topic.slug}
          allowReviews={topic.should_allow_reviews}
          isMuted={isMuted}
        />
        {topic.topic_type === 'rss_feed' && (
          <TopicPublisherTypesAside
            topic={topic}
            isAuthenticated={isAuthenticated}
          />
        )}
        <TopicCategoryTagsAside
          topic={topic}
          isAuthenticated={isAuthenticated}
        />
        <TopicRelatedTopicsAside topic={topic} />
        <TopicCommunitiesAside topic={topic} />
        <TopicFaqPostsAside topic={topic} />
        <TopicUrlTagAside
          topic={topic}
          isAuthenticated={isAuthenticated}
          predicate='landing_page'
          segment='landing_page'
          title={t('extracted.topics.topicRouteLayout.landingPage_a93cb7c7')}
        />
        <TopicUrlTagAside
          topic={topic}
          isAuthenticated={isAuthenticated}
          predicate='terms_of_service'
          segment='terms_of_service'
          title={t('extracted.topics.topicRouteLayout.termsOfService_4afa55bf')}
        />
        {(topic.topic_type === 'referral_program' || topic.referral_program_id !== null) && (
          <ReferralLinksAsideWrapper>
            <ReferralLinksAside topic={topic} />
          </ReferralLinksAsideWrapper>
        )}
      </SequentialAsideSuspense>
    </>
  )
}

async function TopicPodcastMetadata({
  t,
  rssFeeds,
  topicId,
}: Pick<TopicRouteAsidesProps, 't' | 'rssFeeds'> & { topicId: string }) {
  // The sources section reports a failed shared feed read in this column.
  const feed = (await rssFeeds.catch(() => null))?.results[0]
  return feed?.feed_type === 'podcast' && feed.topic.id === topicId ? (
    <PodcastShowMetadataAside
      t={t}
      feed={feed}
    />
  ) : null
}
