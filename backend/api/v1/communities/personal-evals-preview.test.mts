import { describe, expect, it } from 'vitest'
import { createPersonalSuite } from '@services/eval-runner/personal'
import { listEvalCases } from '@services/evals/case-reads'
import { setupModerator } from '@voucha/test-helpers/api/personal-evals'
import { createClassifierFixture } from '@voucha/test-helpers/data-stores/psql/classifiers'
import { setPersonalEvalSource } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { deleteTestPost } from '@voucha/test-helpers/entities/posts'
import { deleteTestStory } from '@voucha/test-helpers/entities/stories'
import { softDeleteTestRssFeedItem } from '@voucha/test-helpers/entities/url-ranking'

describe('personal eval previews', () => {
  it.each(['post', 'item', 'story'] as const)(
    'hides the preview of a deleted %s while retaining the suite',
    async source => {
      const { moderator, request, path, community } = await setupModerator(true)
      const { id } = await createPersonalSuite(moderator, community.id, {
        rule: 'Mentions dogs',
        text: 'A cat',
        matches: false,
      })
      const { results } = await listEvalCases(moderator, id)
      const fixture = await createClassifierFixture()
      const sources = {
        post: [fixture.postId, deleteTestPost],
        item: [fixture.rssFeedItemId, softDeleteTestRssFeedItem],
        story: [fixture.storyId, deleteTestStory],
      } as const
      const [sourceId, remove] = sources[source]
      await setPersonalEvalSource(results[0]!.id, source, sourceId)
      const sets = async () => (await request.get(path).expect(200)).body.sets
      expect(await sets()).toMatchObject([
        { id, preview: expect.stringContaining('Mentions dogs') },
      ])
      await remove(sourceId)
      expect(await sets()).toMatchObject([{ id, preview: null }])
    },
  )
})
