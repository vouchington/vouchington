import { describe, expect, it } from 'vitest'
import { mentionConfigByType } from './config.mts'

describe('topic mention resolution', () => {
  it.each([
    { topic_type: 'topic', slug: 'cryptocurrency', expectedUrl: '/topic/cryptocurrency' },
    { topic_type: 'bank_account', slug: 'ally-savings', expectedUrl: '/bank-account/ally-savings' },
    { topic_type: 'rss_feed', slug: 'tech-feed', expectedUrl: '/source/tech-feed' },
    { topic_type: 'card', slug: 'chase-sapphire', expectedUrl: '/card/chase-sapphire' },
  ])(
    'resolves $topic_type mentions to singular detail URL $expectedUrl',
    ({ topic_type, slug, expectedUrl }) => {
      const topicConfig = mentionConfigByType.get('topic')!
      const resolved = topicConfig.buildResolved(
        {
          type: 'topic',
          raw: `#${slug}`,
          identifier: slug,
          startIndex: 0,
          endIndex: slug.length + 1,
        },
        {
          id: 'topic-1',
          slug,
          name: 'Topic Name',
          topic_type,
        },
      )
      expect(resolved).toMatchObject({
        type: 'topic',
        slug,
        topicType: topic_type,
        url: expectedUrl,
      })
    },
  )
})
