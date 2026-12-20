import { describe, expect, it } from 'vitest'
import { getDefaultTopicSubpage } from './topic-default-subpage.mts'

describe('getDefaultTopicSubpage', () => {
  const baseTopic = { topic_type: 'card', referral_program_id: null }

  function makeMetrics(
    count: Partial<Record<'discussions' | 'reviews' | 'experiences' | 'news' | 'latest', number>>,
  ) {
    return { count: { discussions: 0, reviews: 0, experiences: 0, news: 0, latest: 0, ...count } }
  }

  it('returns posts when discussions count > 0', () => {
    expect(getDefaultTopicSubpage(makeMetrics({ discussions: 1 }), baseTopic)).toBe('posts')
  })

  it('returns posts when reviews count > 0', () => {
    expect(getDefaultTopicSubpage(makeMetrics({ reviews: 1 }), baseTopic)).toBe('posts')
  })

  it('opens experiences before other populated tabs', () => {
    expect(getDefaultTopicSubpage(makeMetrics({ discussions: 1, experiences: 1 }), baseTopic)).toBe(
      'experiences',
    )
  })

  it('returns referral-links for referral_program topic type', () => {
    const referralTopic = {
      topic_type: 'referral_program',
      referral_program_id: null,
    }
    expect(getDefaultTopicSubpage(makeMetrics({}), referralTopic)).toBe('referral-links')
  })

  it('returns referral-links when referral_program_id is set', () => {
    const topicWithReferral = { topic_type: 'card', referral_program_id: 'rp-123' }
    expect(getDefaultTopicSubpage(makeMetrics({}), topicWithReferral)).toBe('referral-links')
  })

  it('returns latest when latest count > 0', () => {
    expect(getDefaultTopicSubpage(makeMetrics({ latest: 5 }), baseTopic)).toBe('latest')
  })

  it('returns news when news count > 0', () => {
    expect(getDefaultTopicSubpage(makeMetrics({ news: 3 }), baseTopic)).toBe('news')
  })

  it('prefers latest over news', () => {
    expect(getDefaultTopicSubpage(makeMetrics({ latest: 5, news: 3 }), baseTopic)).toBe('latest')
  })

  it('prefers posts over latest when both exist', () => {
    expect(getDefaultTopicSubpage(makeMetrics({ discussions: 1, latest: 5 }), baseTopic)).toBe(
      'posts',
    )
  })

  it('falls back to posts when all counts are 0', () => {
    expect(getDefaultTopicSubpage(makeMetrics({}), baseTopic)).toBe('posts')
  })

  it('falls back to posts when metrics are undefined', () => {
    expect(getDefaultTopicSubpage(undefined, baseTopic)).toBe('posts')
  })

  it('falls back to latest (not posts) when all counts are 0 and topic_type is rss_feed', () => {
    const rssFeedTopic = { topic_type: 'rss_feed', referral_program_id: null }
    expect(getDefaultTopicSubpage(makeMetrics({}), rssFeedTopic)).toBe('latest')
  })

  it('falls back to latest when metrics are undefined for rss_feed topic', () => {
    const rssFeedTopic = { topic_type: 'rss_feed', referral_program_id: null }
    expect(getDefaultTopicSubpage(undefined, rssFeedTopic)).toBe('latest')
  })

  it('prefers Latest to discussions on an RSS source with no visible experiences', () => {
    const rssFeedTopic = { topic_type: 'rss_feed', referral_program_id: null }
    const metrics = makeMetrics({ discussions: 1, experiences: 1, latest: 5 })
    expect(getDefaultTopicSubpage(metrics, rssFeedTopic)).toBe('experiences')
    expect(getDefaultTopicSubpage(metrics, rssFeedTopic, false)).toBe('latest')
    expect(getDefaultTopicSubpage(makeMetrics({ discussions: 1, latest: 5 }), rssFeedTopic)).toBe(
      'latest',
    )
  })

  it('uses viewer_count to trigger posts tab when public count is 0', () => {
    const metricsWithViewer = {
      ...makeMetrics({}),
      viewer_count: { discussions: 1, reviews: 0, experiences: 0 },
    }
    expect(getDefaultTopicSubpage(metricsWithViewer, baseTopic)).toBe('posts')
  })
})
