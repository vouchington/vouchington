import { getPostElectionByIdCachedBatch, getTopicByAnyCachedBatch } from '@services/entity-fetch'
import { searchRssFeedsCached } from '@services/entity-fetch/rss-feeds'
import {
  getPostIdsCached,
  getTopicIdsCached,
  searchCommunitiesCached,
} from '@services/entity-fetch/search-caches'
import { getPaginationLimits } from '@services/pagination'
import { getAnonymousPostRowsByIdsCached } from '@services/posts/anonymous-snapshot'
import { parsePostsSearchParams } from '@services/search-params'
import {
  ARTICLE_LANDING_CARD_LIMIT,
  landingPostsQuery,
  type ArticleLandingCardSource,
} from '@ts-shared/route-classification/article-landing-cards'
import { getSourceTitle } from '@ts-shared/utils/source-topic-name'
import { getTopicTypeSlug } from '@voucha/types/entities/topic'
import { linkUserText } from './markdown-link.mts'
import { canIndexMarkdownPost, getPostUrl } from './post-markdown.mts'

const siteOrigin = process.env.SITE_ORIGIN ?? 'https://voucha.ai'

type Translate = (key: string) => string

/** Links what `/md/posts` would list: a new post without a positive score stays out. */
export async function listPostLinks(postIds: string[], untitled: string): Promise<string[]> {
  if (postIds.length === 0) return []
  const [rows, elections] = await Promise.all([
    getAnonymousPostRowsByIdsCached(postIds, 'discovery'),
    getPostElectionByIdCachedBatch(postIds),
  ])
  const votes = new Map(elections.flatMap(vote => (vote ? [[vote.id, vote] as const] : [])))
  return rows.flatMap(({ post }) =>
    post && canIndexMarkdownPost(post, votes.get(post.id))
      ? [`- ${linkUserText(post.title?.trim() || untitled, getPostUrl(post))}`]
      : [],
  )
}

/** The signed-out version of the cards on the matching web page. */
export async function listLandingCardLinks(
  source: ArticleLandingCardSource,
  t: Translate,
): Promise<string[]> {
  switch (source.kind) {
    case 'reviews':
    case 'experiences': {
      const { shouldReturnEmpty, searchOptions } = await parsePostsSearchParams(
        { ...landingPostsQuery(source), sort: 'new', limit: String(ARTICLE_LANDING_CARD_LIMIT) },
        getPaginationLimits(ARTICLE_LANDING_CARD_LIMIT),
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
