import { write } from '@data-stores/psql'
import { POST_CLASSIFIER_REMOTE_QUESTIONS } from '@voucha/types/entities/post-classifier'
import {
  type ClassifierGoldenFixture,
  autotaggerGoldenFixtures,
  postClassifierGoldenFixtures,
} from '@modules/eval-goldens'
import sql from 'sql-template-strings'

const setIds = {
  'autotagger-agent': '019c64e6-f720-7863-a001-000000000001',
  tagging: '019c64e6-f720-7863-a001-000000000002',
  'post-classifier': '019c64e6-f720-7863-a001-000000000003',
}

function goldenCase(fixture: ClassifierGoldenFixture, suite: keyof typeof setIds) {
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
          key: (suite === 'tagging' ? 'topic:' : '') + name.toLowerCase().replaceAll(' ', '-'),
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
    candidate_snapshot: candidates.map(({ key, title, name }) => ({
      key,
      title,
      body: '',
      ...(suite === 'autotagger-agent'
        ? { syntheticTopicSlug: key }
        : { acceptableBands: fixture.expected[name]!.acceptableBands }),
    })),
    expected_labels: positive.map(({ key }) => key),
    priority: highImpact ? 'high' : post ? 'medium' : 'low',
  }
}

// Insert each set and its cases together. A rerun leaves curator edits intact and never admits pilots.
export async function seedGoldenEvals(ids = setIds) {
  const topics = autotaggerGoldenFixtures.map(fixture => goldenCase(fixture, 'autotagger-agent'))
  const tagging = autotaggerGoldenFixtures.map(fixture => goldenCase(fixture, 'tagging'))
  const posts = postClassifierGoldenFixtures.map(fixture => goldenCase(fixture, 'post-classifier'))
  if (topics.length + tagging.length + posts.length > 100)
    throw new RangeError('Golden eval seed exceeds 100 cases')
  const suites = [
    { id: ids['autotagger-agent'], slug: 'autotagger-agent', kind: 'topics', cases: topics },
    { id: ids.tagging, slug: 'tagging', kind: 'classifier', cases: tagging },
    { id: ids['post-classifier'], slug: 'post-classifier', kind: 'classifier', cases: posts },
  ]
  const result = await write(sql`/* seedGoldenEvals */
    WITH seeds AS (
      SELECT id, slug, kind, cases FROM jsonb_to_recordset(${JSON.stringify(suites)}::jsonb)
        AS seed(id uuid, slug text, kind eval_grader_kinds, cases jsonb)
    ), inserted AS (
      INSERT INTO eval_sets (id, classifier_id, grader_kind)
      SELECT seeds.id, c.id, seeds.kind FROM seeds
      LEFT JOIN classifiers c ON c.slug = seeds.slug AND c.deleted_at IS NULL
      ORDER BY seeds.id ASC NULLS LAST
      ON CONFLICT (id) DO NOTHING RETURNING id
    )
    INSERT INTO eval_cases (eval_set_id, input_snapshot, candidate_snapshot, source_visibility,
      expected_labels, priority, is_required, has_candidates)
    SELECT inserted.id, e.input_snapshot, e.candidate_snapshot, 'custom', e.expected_labels,
      e.priority, false, jsonb_array_length(e.candidate_snapshot) > 0
    FROM inserted JOIN seeds ON seeds.id = inserted.id
    CROSS JOIN LATERAL jsonb_to_recordset(seeds.cases) AS e(
      input_snapshot jsonb, candidate_snapshot jsonb, expected_labels text[], priority eval_case_priorities)`)
  return result.rowCount
}
