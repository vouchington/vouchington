import { describe, expect, it } from 'vitest'
import { captureEmptyWrites } from '@voucha/test-helpers/query-routing'
import { LIVE_POST_TOPIC_FAMILIES, listLivePostTopicPage } from './live-post-topic-pages.mts'

const sources = {
  post_data_topics: 'post_experience_topics',
  post_review_topics: 'post_review_topic_ratings',
  post_topic_relations: 'relation__post__category__topic',
  post_alias_relations: 'relation__post__category__topic_alias',
  post_alias_sources: 'post_topic_alias_sources',
}

describe('live post topic routing', () => {
  it.each(LIVE_POST_TOPIC_FAMILIES)(
    'reads the configured live topic source for %s',
    async family => {
      using write = captureEmptyWrites()
      await listLivePostTopicPage(crypto.randomUUID(), family, null)
      expect(write).toHaveBeenLastCalledWith(
        expect.stringContaining(`FROM ${sources[family]} `),
        expect.any(Array),
      )
    },
  )
})
