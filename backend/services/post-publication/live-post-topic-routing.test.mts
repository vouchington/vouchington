import { describe, expect, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers'
import { expectedLivePostTopicQueries } from '@voucha/test-helpers/live-post-topic-queries'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { LIVE_POST_TOPIC_FAMILIES, listLivePostTopicPage } from './live-post-topic-pages.mts'
import { postPublicationWorkConfig } from './work-limits.mts'

describe('live post topic routing', () => {
  it.each(LIVE_POST_TOPIC_FAMILIES)(
    'reads the first and continuation pages for %s',
    async family => {
      onTestFinished(
        overrideDynamicConfigFieldsForTest(postPublicationWorkConfig, { capture_batch_size: 3 }),
      )
      const postId = crypto.randomUUID()
      const cursor = crypto.randomUUID()
      const composite = family === 'post_alias_sources'
      const after = composite ? JSON.stringify([cursor, 'markdown']) : cursor
      const statements = await captureScopedTestQueries(async () => {
        await listLivePostTopicPage(postId, family, null)
        await listLivePostTopicPage(postId, family, after)
      })
      const text = expectedLivePostTopicQueries[family]
      expect(statements).toMatchObject([
        { text, values: composite ? [postId, null, null, 3] : [postId, null, 3] },
        { text, values: composite ? [postId, cursor, 'markdown', 3] : [postId, cursor, 3] },
      ])
    },
  )
})
