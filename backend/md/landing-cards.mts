import { searchCommunitiesCached } from '@services/entity-fetch/community-search-cache'
import { getPostElectionByIdCachedBatch, getTopicByAnyCachedBatch } from '@services/entity-fetch'
import { searchRssFeedsCached } from '@services/entity-fetch/rss-feeds'
import { getPostIdsCached, getTopicIdsCached } from '@services/entity-fetch/search-caches'
import { getPaginationLimits } from '@services/pagination'
import { getAnonymousPostRowsByIdsCached } from '@services/posts/anonymous-snapshot'
import { preparePostsSearchParams, resolvePostsSearchParams } from '@services/search-params'
import {
  ARTICLE_LANDING_CARD_LIMIT,
  landingPostsQuery,
  type ArticleLandingCardSource,
} from '@ts-shared/route-classification/article-landing-cards'
import { getSourceTitle } from '@ts-shared/utils/source-topic-name'
import { getTopicTypeSlug } from '@voucha/types/entities/topic'
import type { Translate } from './markdown-copy.mts'
import { linkUserText } from './markdown-link.mts'
import { canIndexMarkdownPost, getPostUrl } from './post-markdown.mts'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'

/**
 * How many of the newest posts to read for a few cards. Posts without a positive score are dropped
 * after the read, so reading only as many as the page shows could leave it with none.
 */
export const POST_CARD_CANDIDATES = 25

/** Links the first posts that `/md/posts` would list: one without a positive score stays out. */
export async function listPostLinks(
  postIds: string[],
  untitled: string,
  limit: number,
): Promise<string[]> {
  if (postIds.length === 0) return []
  const [rows, elections] = await Promise.all([
    getAnonymousPostRowsByIdsCached(postIds, 'discovery'),
    getPostElectionByIdCachedBatch(postIds),
  ])
  const votes = new Map(elections.flatMap(vote => (vote ? [[vote.id, vote] as const] : [])))
  return rows
    .flatMap(({ post }) =>
      post && canIndexMarkdownPost(post, votes.get(post.id))
        ? [`- ${linkUserText(post.title?.trim() || untitled, getPostUrl(post))}`]
        : [],
    )
    .slice(0, limit)
}

/** The signed-out version of the cards on the matching web page. */
export async function listLandingCardLinks(
  source: ArticleLandingCardSource,
  t: Translate,
): Promise<string[]> {
  switch (source.kind) {
    case 'reviews':
    case 'experiences': {
      const { shouldReturnEmpty, searchOptions } = await resolvePostsSearchParams(
        preparePostsSearchParams(
          { ...landingPostsQuery(source), sort: 'new', limit: String(POST_CARD_CANDIDATES) },
          getPaginationLimits(POST_CARD_CANDIDATES),
        ),
        // Every reader gets the signed-out list, so the tag lookup can use the shared cache.
        { anonymous: true },
      )
      if (shouldReturnEmpty) return []
      const { results } = await getPostIdsCached(searchOptions)
      return listPostLinks(
        results.map(({ id }) => id),
        t(
          source.kind === 'reviews'
            ? 'shared.untitledPost.review'
            : 'shared.untitledPost.experience',
        ),
        ARTICLE_LANDING_CARD_LIMIT,
      )
    }
    case 'podcasts':
    case 'channels': {
      const feeds = await searchRssFeedsCached({
        sort: 'trending',
        time_range: 'week',
        feed_type: source.kind === 'podcasts' ? 'podcast' : 'video',
        limit: ARTICLE_LANDING_CARD_LIMIT,
      })
      return feeds.map(
        ({ title, topic }) =>
          `- ${linkUserText(getSourceTitle(title, topic.name) || t('shared.sourceKind.untitled'), `${siteOrigin}/${getTopicTypeSlug(topic.topic_type)}/${topic.slug}/latest`)}`,
      )
    }
    case 'communities': {
      const { results } = await searchCommunitiesCached({
        sort: 'members',
        limit: ARTICLE_LANDING_CARD_LIMIT,
      })
      return results.map(
        ({ name, slug }) => `- ${linkUserText(name, `${siteOrigin}/communities/${slug}`)}`,
      )
    }
    case 'referral_programs': {
      const { results } = await getTopicIdsCached({
        sort: 'link_count',
        limit: ARTICLE_LANDING_CARD_LIMIT,
      })
      const ids = results.map(({ id }) => id)
      const topics = await getTopicByAnyCachedBatch(ids)
      return topics.flatMap(topic =>
        // A topic merged since the ranking was made comes back as another, unranked topic.
        topic && ids.includes(topic.id)
          ? [
              `- ${linkUserText(topic.name, `${siteOrigin}/${getTopicTypeSlug(topic.topic_type)}/${topic.slug}/referral-links`)}`,
            ]
          : [],
      )
    }
  }
}
