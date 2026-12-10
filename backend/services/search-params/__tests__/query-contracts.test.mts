import { describe, expect, expectTypeOf, it } from 'vitest'
import { parsePostsSearchParams, preparePostsSearchParams } from '../parse-posts.mts'
import { parseTopicsSearchParams } from '../parse-topics.mts'
import { parseHostnamesSearchParams } from '../parse-hostnames.mts'
import { parseRssFeedsSearchParams, prepareRssFeedsSearchParams } from '../parse-rss-feeds.mts'
import {
  parseRssFeedItemsSearchParams,
  prepareRssFeedItemsSearchParams,
} from '../parse-rss-feed-items.mts'
import { withInternalOmitLimit } from '../types.mts'

function sortedParameterNames(queryContract: Readonly<Record<string, unknown>>): string[] {
  return Object.keys(queryContract).toSorted()
}

describe('search parameter query contracts', () => {
  it('prepares valid posts wire values for contract validation without resolving identifiers', () => {
    expect(
      preparePostsSearchParams({
        drafts: '1',
        limit: '10',
        topics: 'one, two,,',
      }).validationQuery,
    ).toEqual({ drafts: true, limit: 10, topics: ['one', 'two'] })
  })

  it('keeps malformed posts UUIDs and scalar arrays visible to contract validation', () => {
    expect(
      preparePostsSearchParams({
        story_id: 'not-a-uuid',
        topics: ['one,two'],
      }).validationQuery,
    ).toEqual({ story_id: 'not-a-uuid', topics: ['one,two'] })
  })

  it('prepares RSS feed nullable booleans while preserving invalid values', () => {
    expect(
      prepareRssFeedsSearchParams({ discoverable: 'yes', enabled: 'NULL', feed_type: 'podcast' })
        .validationQuery,
    ).toEqual({ discoverable: 'yes', enabled: 'null', feed_type: 'podcast' })
  })

  it('preserves RSS item semantic-search precedence and its ignored similar-window range', () => {
    expect(
      prepareRssFeedItemsSearchParams({
        q: '#unresolved-tag',
        semantic_search_query: 'cashback',
        similar_window_days: '999',
      }).validationQuery,
    ).toEqual({ q: '#unresolved-tag', semantic_search_query: 'cashback' })
  })

  it('projects valid RSS item windows and preserves malformed values for validation', () => {
    expect(prepareRssFeedItemsSearchParams({ similar_window_days: '30' }).validationQuery).toEqual({
      similar_window_days: 30,
    })
    expect(prepareRssFeedItemsSearchParams({ similar_window_days: '1.5' }).validationQuery).toEqual(
      {
        similar_window_days: '1.5',
      },
    )
    expect(prepareRssFeedItemsSearchParams({ similar_window_days: 'abc' }).validationQuery).toEqual(
      {
        similar_window_days: 'abc',
      },
    )
  })

  it("projects singular RSS media aliases with the parser's CSV and repeated wire grammar", () => {
    expect(
      prepareRssFeedItemsSearchParams({
        media_type: ' audio, video ',
        media_types: 'article',
      }).validationQuery,
    ).toEqual({ media_type: ['audio', 'video'], media_types: ['article'] })
    expect(
      prepareRssFeedItemsSearchParams({ media_type: ['audio', 'video'] }).validationQuery,
    ).toEqual({ media_type: ['audio', 'video'] })
  })

  it('publishes the complete posts query contract', () => {
    expect(sortedParameterNames(parsePostsSearchParams.queryContract)).toEqual(
      [
        'after',
        'category',
        'categories',
        'community_id',
        'creator',
        'experience_result',
        'experience_credit_score_range',
        'experience_topic',
        'experience_template_key',
        'drafts',
        'has_hacker_news_references',
        'limit',
        'post_types',
        'q',
        'review_topic',
        'semantic_search_query',
        'similar_post',
        'similar_rss_feed_item',
        'similar_topic',
        'sort',
        'story_id',
        'topic_recommendation_status',
        'text_search_query',
        'time_range',
        'trending_min_score',
        'topic',
        'topics',
        'url',
      ].toSorted(),
    )
    expect(parsePostsSearchParams.queryContract).not.toHaveProperty('omitLimit')
  })

  it('publishes the complete topics query contract', () => {
    expect(sortedParameterNames(parseTopicsSearchParams.queryContract)).toEqual(
      [
        'after',
        'limit',
        'q',
        'rss_feed',
        'semantic_search_query',
        'similar_post',
        'similar_rss_feed_item',
        'similar_topic',
        'slugs',
        'sort',
        'spending_category',
        'text_search_query',
        'topic_types',
      ].toSorted(),
    )
    expect(parseTopicsSearchParams.queryContract).not.toHaveProperty('omitLimit')
  })

  it('publishes the complete hostnames query contract', () => {
    expect(sortedParameterNames(parseHostnamesSearchParams.queryContract)).toEqual(
      [
        'after',
        'is_blocked',
        'is_crawlable',
        'hostname',
        'include_descendants',
        'limit',
        'query',
        'sort',
        'topic',
        'topic_match',
        'topics',
      ].toSorted(),
    )
    expect(parseHostnamesSearchParams.queryContract.limit).toEqual({
      kind: 'integer',
      minimum: 1,
      maximum: 100,
      default: 50,
    })
  })

  it('publishes RSS feed metadata without route-owned pagination', () => {
    expect(sortedParameterNames(parseRssFeedsSearchParams.queryContract)).toEqual(
      [
        'category',
        'discoverable',
        'enabled',
        'feed_type',
        'include_descendants',
        'publisher_type',
        'publisher_type_match',
        'publisher_types',
        'q',
        'sort',
        'text_search_query',
        'topic',
        'time_range',
        'topic_match',
        'topics',
      ].toSorted(),
    )
    expect(parseRssFeedsSearchParams.queryContract).not.toHaveProperty('limit')
    expect(parseRssFeedsSearchParams.queryContract).not.toHaveProperty('after')
  })

  it('publishes RSS feed item media aliases through pagination metadata', () => {
    expect(sortedParameterNames(parseRssFeedItemsSearchParams.queryContract)).toEqual(
      [
        'after',
        'category_topic',
        'category_topics',
        'has_hacker_news_references',
        'has_related_posts',
        'limit',
        'media_type',
        'media_types',
        'q',
        'read',
        'rss_feed',
        'rss_feeds',
        'semantic_search_query',
        'similar_window_days',
        'story_id',
        'text_search_query',
        'topic',
        'topics',
      ].toSorted(),
    )
    expect(parseRssFeedItemsSearchParams.queryContract.media_type).toMatchObject({
      kind: 'csv-array',
      items: { kind: 'enum', values: ['article', 'audio', 'video'] },
      style: 'form',
      explode: false,
    })
    expect(parseRssFeedItemsSearchParams.queryContract.media_types).toMatchObject({
      kind: 'csv-array',
      style: 'form',
      explode: false,
    })
  })

  it('adds internal limit control without exposing it on parsed input', () => {
    const parsedOptions = { limit: 25 }
    const internalOptions = withInternalOmitLimit(parsedOptions)

    expect(internalOptions).toBe(parsedOptions)
    expect(internalOptions).not.toHaveProperty('omitLimit')
    expectTypeOf(internalOptions.omitLimit).toEqualTypeOf<boolean | undefined>()

    internalOptions.omitLimit = false
    expect(internalOptions).toHaveProperty('omitLimit', false)

    // @ts-expect-error -- public parsing must not populate internal limit control
    withInternalOmitLimit({ limit: 25, omitLimit: true })
  })

  it('rejects broad search option records that can contain internal limit control', () => {
    const broadSearchOptions: Record<string, unknown> = { limit: 25, omitLimit: true }

    expect(broadSearchOptions).toHaveProperty('omitLimit', true)

    // @ts-expect-error -- an index signature can already contain internal limit control
    withInternalOmitLimit(broadSearchOptions)
  })

  it('rejects search option unions when any member can contain internal limit control', () => {
    function makeUnionSearchOptions(
      includeInternalControl: boolean,
    ): { limit: number } | { limit: number; omitLimit: boolean } {
      return includeInternalControl ? { limit: 25, omitLimit: true } : { limit: 25 }
    }
    const unionSearchOptions = makeUnionSearchOptions(true)

    expect(unionSearchOptions).toHaveProperty('omitLimit', true)

    // @ts-expect-error -- every union member must exclude internal limit control
    withInternalOmitLimit(unionSearchOptions)
  })
})
