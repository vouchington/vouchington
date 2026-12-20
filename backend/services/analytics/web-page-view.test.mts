import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import { flush } from '@data-stores/analytics/backend-local'
import { queryTestAnalyticsWebPageViewsByKindAndPage } from '@voucha/test-helpers/data-stores/analytics/queries'
import { recordPageView } from './web-page-view.mts'

describe('web-page-view', () => {
  let testDir: string

  beforeAll(async () => {
    testDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'analytics-web-page-view-test-'))
    process.env.ANALYTICS_LOCAL_DIR = testDir
    process.env.ANALYTICS_BACKEND = 'local'
  })

  afterAll(async () => {
    await fs.promises.rm(testDir, { recursive: true })
  })

  it.each(['landing_page', 'topic', 'post', 'rss_feed', 'rss_feed_item', 'user'] as const)(
    'records a %s view with the viewer identity',
    async pageKind => {
      const pageId = crypto.randomUUID()
      const sessionId = crypto.randomUUID()
      const userId = crypto.randomUUID()
      recordPageView(pageKind, { pageId, sessionId, userId })
      await flush()

      const rows = await queryTestAnalyticsWebPageViewsByKindAndPage(pageKind, pageId)
      expect(rows).toMatchObject([{ page_kind: pageKind, session_id: sessionId, user_id: userId }])
    },
  )
})
