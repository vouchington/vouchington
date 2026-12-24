import {
  ARTICLE_LANDING_CARD_LIMIT,
  landingPostsQuery,
  type ArticleLandingCardSource,
} from '@ts-shared/route-classification/article-landing-cards'
import type { Translator } from '@ts-shared/ui-messages'
import { readOptionalSection } from '@/components/shared/read-optional-section'
import { getCommunities } from '@/lib/api/server/communities'
import { getPosts } from '@/lib/api/server/posts'
import { getRssFeeds } from '@/lib/api/server/rss-feeds'
import { getTrendingReferralPrograms } from '@/lib/api/server/trending-referral-programs'
import { communityHref, topicHref } from '@/lib/links/entity-href'
import { getRssFeedDisplayTitle } from '@/lib/topics/display-name'
import type { LandingCard } from './landing-cards'
import { postCards } from './post-cards'

/** The cards for one topic page, or `null` when the read fails. */
export function readLandingCards(
  source: ArticleLandingCardSource,
  translations: Promise<Translator>,
) {
  return readOptionalSection(readCards(source, translations), `explore/cards-${source.kind}`)
}

async function readCards(
  source: ArticleLandingCardSource,
  translations: Promise<Translator>,
): Promise<LandingCard[]> {
  switch (source.kind) {
    case 'reviews':
    case 'experiences': {
      const [t, data] = await Promise.all([
        translations,
        getPosts({
          searchParams: {
            ...landingPostsQuery(source),
            sort: 'new',
            limit: ARTICLE_LANDING_CARD_LIMIT,
          },
        }),
      ])
      return source.kind === 'reviews'
        ? postCards(data, 'review', t('shared.untitledPost.review'))
        : postCards(data, 'experience', t('shared.untitledPost.experience'))
    }
    case 'podcasts':
    case 'channels': {
      const [t, { results }] = await Promise.all([
        translations,
        getRssFeeds({
          searchParams: {
            sort: 'trending',
            feed_type: source.kind === 'podcasts' ? 'podcast' : 'video',
            apply_mutes: true,
            limit: ARTICLE_LANDING_CARD_LIMIT,
          },
        }),
      ])
      return results.map(feed => ({
        id: feed.id,
        href: topicHref(feed.topic, 'latest'),
        title: getRssFeedDisplayTitle(feed, t),
      }))
    }
    case 'communities': {
      // A member's own private communities can rank here too, so read past them.
      const data = await getCommunities({
        searchParams: { sort: 'members', limit: ARTICLE_LANDING_CARD_LIMIT * 4 },
      })
      return data.results
        .flatMap(({ id }) => {
          const community = data.communities[id]
          return community?.visibility === 'public'
            ? [{ id, href: communityHref(community), title: community.name }]
            : []
        })
        .slice(0, ARTICLE_LANDING_CARD_LIMIT)
    }
    case 'referral_programs': {
      const data = await getTrendingReferralPrograms({
        searchParams: { limit: ARTICLE_LANDING_CARD_LIMIT },
      })
      return data.results.flatMap(({ id }) => {
        const topic = data.topics[id]
        return topic ? [{ id, href: topicHref(topic, 'referral-links'), title: topic.name }] : []
      })
    }
  }
}
