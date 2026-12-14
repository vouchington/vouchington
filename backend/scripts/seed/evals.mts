import { beginTransaction } from '@data-stores/psql'
import { POST_CLASSIFIER_REMOTE_QUESTIONS } from '@voucha/types/entities/post-classifier'
import {
  autotaggerGoldenFixtures,
  postClassifierGoldenFixtures,
} from '@voucha/test-helpers/classifier-golden-fixtures'
import type { ClassifierGoldenFixture } from '@voucha/test-helpers/classifier-golden-set'
import sql from 'sql-template-strings'

const setIds = {
  'autotagger-agent': '019c64e6-f720-7863-a001-000000000001',
  tagging: '019c64e6-f720-7863-a001-000000000002',
  'post-classifier': '019c64e6-f720-7863-a001-000000000003',
}

function goldenCase(fixture: ClassifierGoldenFixture) {
  const rss = fixture.subjectKind === 'rss-feed-item'
  const post = typeof fixture.candidateSlate === 'string'
  const candidates =
    typeof fixture.candidateSlate === 'string'
      ? POST_CLASSIFIER_REMOTE_QUESTIONS.map(({ topicSlug, questionId, question }) => ({
          name: topicSlug,
          key: questionId,
          title: question,
        }))
      : fixture.candidateSlate.map(name => ({
          name,
          key: name.toLowerCase().replaceAll(' ', '-'),
          title: name,
        }))
  const positive = candidates.filter(({ name }) => {
    const expectation = fixture.expected[name]
    if (!expectation) throw new Error(`Missing expectation for ${fixture.id}: ${name}`)
    return expectation.acceptableBands.includes('at-or-above-upper')
  })
  // A missed explicit solicitation affects marketplace and promotion enforcement.
  const highImpact = positive.some(({ name }) =>
    ['selling', 'buying', 'trade', 'for-hire', 'hiring', 'self-promotion'].includes(name),
  )
  return {
    input_snapshot: {
      title: rss
        ? 'Synthetic airport lounge review'
        : post
          ? 'Synthetic post classifier regression fixture'
          : 'Synthetic autotagger regression fixture',
      body: fixture.state,
      ...(rss ? { rss_media_type: 'article' } : {}),
    },
    candidate_snapshot: candidates.map(({ key, title }) => ({ key, title, body: '' })),
    expected_labels: positive.map(({ key }) => key),
    priority: highImpact ? 'high' : post ? 'medium' : 'low',
  }
}

// Insert each set and its cases together. A rerun leaves curator edits intact and never admits pilots.
export async function seedGoldenEvals(ids = setIds) {
  const topics = autotaggerGoldenFixtures.map(goldenCase)
  const posts = postClassifierGoldenFixtures.map(goldenCase)
  if (topics.length * 2 + posts.length > 100)
    throw new RangeError('Golden eval seed exceeds 100 cases')
  await using query = await beginTransaction()
  for (const [slug, kind, cases] of [
    ['autotagger-agent', 'topics', topics],
    ['tagging', 'classifier', topics],
    ['post-classifier', 'classifier', posts],
  ] as const) {
    await query(sql`/* seedGoldenEvals */
      WITH suite AS (
        INSERT INTO eval_sets (id, classifier_id, grader_kind)
        VALUES (${ids[slug]}, (SELECT id FROM classifiers WHERE slug = ${slug} AND deleted_at IS NULL), ${kind})
        ON CONFLICT (id) DO NOTHING RETURNING id
      )
      INSERT INTO eval_cases (eval_set_id, input_snapshot, candidate_snapshot, source_visibility,
        expected_labels, priority, is_required)
      SELECT suite.id, c.input_snapshot, c.candidate_snapshot, 'custom', c.expected_labels,
        c.priority, false
      FROM suite CROSS JOIN jsonb_to_recordset(${JSON.stringify(cases)}::jsonb) AS c(
        input_snapshot jsonb, candidate_snapshot jsonb, expected_labels text[], priority eval_case_priorities)`)
  }
  await query.commit()
}
