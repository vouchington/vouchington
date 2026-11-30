import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestPost } from '@voucha/test-helpers/entities/create-test-entities'
import { createTopHashtagPostSourceForTest } from '@voucha/test-helpers/entities/top-hashtags'
import { refreshMaterializedViewForTest } from '@voucha/test-helpers/refresh-materialized-view-for-test'
import { encodeCursor } from '@modules/pagination'
import { createUnlinkedTopicAlias } from '@services/topics/aliases'
import { topicsWorkConfig } from '@services/topics/work-limits'
import { v7 as uuidv7 } from 'uuid'

describe('GET /api/v1/topics/top-hashtags', () => {
  it('returns a typed paginated response and validates mapping', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user!)
    const response = await request.get('/api/v1/topics/top-hashtags').expect(200)
    expect(response.body.results).toEqual(expect.any(Array))
    expect(response.body.topics).toEqual(expect.any(Object))
    expect(response.body.page_info).toMatchObject({ has_next_page: expect.any(Boolean) })
    await request.get('/api/v1/topics/top-hashtags?mapping=unsupported').expect(422)
  })

  it('rejects cursors that omit the complete ranking tuple', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user!)
    const after = encodeCursor({ score: 1, id: uuidv7() })
    await request.get(`/api/v1/topics/top-hashtags?after=${encodeURIComponent(after)}`).expect(400)
  })

  it('accepts a cursor containing the complete top-hashtag ranking tuple', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user!)
    const after = encodeCursor({
      item_count: 3,
      latest_content_at: new Date().toISOString(),
      latest_content_id: uuidv7(),
      topic_alias_id: uuidv7(),
      scope: JSON.stringify({ q: null, mapping: 'all' }),
    })
    await request.get(`/api/v1/topics/top-hashtags?after=${encodeURIComponent(after)}`).expect(200)
  })

  it('returns a usable continuation cursor for an empty inspected window', async ({
    onTestFinished,
  }) => {
    await topicsWorkConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(topicsWorkConfig, { top_hashtag_inspected_row_cap: 1 }),
    )
    const suffix = uuidv7()
    const aliases = await Promise.all(
      [0, 1].map(index => createUnlinkedTopicAlias(`inspected-${index}-${suffix}`)),
    )
    await Promise.all(
      [0, 1, 2].map(async index => {
        const user = await createTestUser()
        const post = await createTestPost({
          user,
          title: `Inspected hashtag source ${index} ${suffix}`,
          privacy: 'public',
          broadcast: 'everyone',
        })
        await Promise.all(
          aliases.map(alias =>
            createTopHashtagPostSourceForTest({
              postId: post.id,
              topicAliasId: alias.id,
              userId: user.id,
              authoredToken: alias.alias,
            }),
          ),
        )
      }),
    )
    await refreshMaterializedViewForTest('mv_top_hashtags')

    const request = createRequest()
    await request.authenticateAs(await createTestUser())
    const path = `/api/v1/topics/top-hashtags?q=missing-${suffix}`
    const first = await request.get(path).expect(200)
    expect(first.body.results).toEqual([])
    expect(first.body.page_info).toEqual({
      has_next_page: true,
      start_cursor: null,
      end_cursor: expect.any(String),
    })
    const next = await request
      .get(`${path}&after=${encodeURIComponent(first.body.page_info.end_cursor)}`)
      .expect(200)
    expect(next.body.results).toEqual([])
    expect(next.body.page_info).toEqual({
      has_next_page: true,
      start_cursor: null,
      end_cursor: expect.any(String),
    })
    expect(next.body.page_info.end_cursor).not.toBe(first.body.page_info.end_cursor)
  })
})
