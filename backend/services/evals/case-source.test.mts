import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { describe, expect, it } from 'vitest'
import { createClassifierCommunityPromptFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import { setEvalRssSource } from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { insertTestStory, setTestItemStoryId } from '../../test-helpers/entities/stories.mts'
import { softDeleteRssFeedItemsForTest } from '../../test-helpers/sql-rss-feeds.mts'
import { caseSource, loadRssInput } from './case-source.mts'

describe('eval case source', () => {
  it('keeps one RSS input revision through story assignment and refresh while the source is live', async () => {
    const { rssFeedItemId } = await createClassifierCommunityPromptFixture()
    const story = await insertTestStory({ title: 'Assigned story' })
    await setEvalRssSource(rssFeedItemId, {
      title: 'Captured title',
      description: '<p>Captured description</p>',
      media_type: 'video',
    })
    const captured = await loadRssInput(rssFeedItemId)
    const selectCapturedSource = () =>
      write(
        sql`/* selectCapturedEvalRssSource */ SELECT title, body, context FROM (`
          .append(caseSource(captured))
          .append(
            sql`) AS source(title, body, visibility, post_id, item_id, community_id, context)`,
          ),
      )
    const expected = {
      title: 'Captured title',
      body: '<p>Captured description</p>',
      context: { rss_media_type: 'video' },
    }

    // Commit each competing write in the gap between capture and insertion.
    await setTestItemStoryId(rssFeedItemId, story.id)
    expect((await selectCapturedSource()).rows).toEqual([expected])
    await setEvalRssSource(rssFeedItemId, {
      title: 'Refreshed title',
      description: '<p>Refreshed description</p>',
      media_type: 'article',
    })
    expect((await selectCapturedSource()).rows).toEqual([expected])
    await softDeleteRssFeedItemsForTest([rssFeedItemId])
    expect((await selectCapturedSource()).rows).toEqual([])
  })
})
