import { write } from '@data-stores/psql'
import { addEvalCaseWithStoryPost } from '@services/eval-runner'
import { createEvalSet } from '@services/evals'

export async function captureStoryPostScenario(adminId: string, registerSet: (id: string) => void) {
  const { rows: storyClassifiers } = await write<{ id: string }>(
    "/* storyPostClassifier */ SELECT id FROM classifiers WHERE slug = 'story-post' LIMIT 1",
  )
  if (!storyClassifiers[0]) return
  // The actor an administrator session with a second factor gives the eval services.
  const administrator = { id: adminId, roles: ['administrator'] }
  const storyPostSetId = await createEvalSet(administrator, {
    classifierId: storyClassifiers[0].id,
    communityId: null,
    graderKind: 'story_post',
  })
  registerSet(storyPostSetId)
  await addEvalCaseWithStoryPost(administrator, {
    evalSetId: storyPostSetId,
    source: { kind: 'custom', title: 'Story', publishedAt: '2026-10-01T00:00:00Z' },
    expectedLabels: [],
    candidates: [{ key: 'article_1', title: 'Headline', body: 'Summary' }],
    priority: 'medium',
    required: false,
  })
}
