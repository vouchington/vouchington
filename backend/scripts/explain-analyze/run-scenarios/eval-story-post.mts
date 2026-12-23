import { loadEvalJobActor } from '@services/evals/authorization'
import { write } from '@data-stores/psql'
import { addEvalCaseWithStoryPost } from '@services/eval-runner'
import { createEvalSet } from '@services/evals'

export async function captureStoryPostScenario(adminId: string, registerSet: (id: string) => void) {
  const { rows: storyClassifiers } = await write<{ id: string }>(
    "/* storyPostClassifier */ SELECT id FROM classifiers WHERE slug = 'story-post' LIMIT 1",
  )
  if (!storyClassifiers[0]) return
  const storyPostSetId = await createEvalSet(await loadEvalJobActor(adminId), {
    classifierId: storyClassifiers[0].id,
    communityId: null,
    graderKind: 'story_post',
  })
  registerSet(storyPostSetId)
  await addEvalCaseWithStoryPost(await loadEvalJobActor(adminId), {
    evalSetId: storyPostSetId,
    source: { kind: 'custom', title: 'Story', publishedAt: '2026-10-01T00:00:00Z' },
    expectedLabels: [],
    candidates: [{ key: 'article_1', title: 'Headline', body: 'Summary' }],
    priority: 'medium',
    required: false,
  })
}
