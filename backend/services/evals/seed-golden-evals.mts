import { write } from '@data-stores/psql'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import { POST_CLASSIFIER_REMOTE_QUESTIONS } from '@voucha/types/entities/post-classifier'
import { STORY_CLUSTERING_CLASSIFIER_SLUG } from '@voucha/types/entities/story-clustering-classifier'
import {
  type ClassifierGoldenFixture,
  type StoryChoiceGoldenFixture,
  autotaggerGoldenFixtures,
  communityModerationGoldenFixtures,
  communityModerationGoldenRules,
  postClassifierGoldenFixtures,
  storyChoiceGoldenFixtures,
} from '@modules/eval-goldens'
import sql from 'sql-template-strings'

const setIds = {
  'autotagger-agent': '019c64e6-f720-7863-a001-000000000001',
  tagging: '019c64e6-f720-7863-a001-000000000002',
  'post-classifier': '019c64e6-f720-7863-a001-000000000003',
  'community-moderation': '019c64e6-f720-7863-a001-000000000004',
  'story-clustering': '019c64e6-f720-7863-a001-000000000005',
}

function goldenCase(
  fixture: ClassifierGoldenFixture,
  suite: Exclude<keyof typeof setIds, 'story-clustering'>,
) {
  const rss = fixture.subjectKind === 'rss-feed-item'
  const post = typeof fixture.candidateSlate === 'string'
  const rules: Record<string, string> = communityModerationGoldenRules
  const candidates =
    typeof fixture.candidateSlate === 'string'
      ? POST_CLASSIFIER_REMOTE_QUESTIONS.map(({ topicSlug, questionId, question }) => ({
          name: topicSlug,
          key: questionId,
          title: question,
          body: '',
        }))
      : fixture.candidateSlate.map(name =>
          // A community rule is frozen as its moderator text, as a revision case stores it.
          suite === 'community-moderation'
            ? { name, key: name, title: '', body: rules[name]! }
            : {
                name,
                key:
                  (suite === 'tagging' ? 'topic:' : '') + name.toLowerCase().replaceAll(' ', '-'),
                title: name,
                body: '',
              },
        )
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
      title:
        fixture.title ??
        (rss
          ? 'Synthetic airport lounge review'
          : post
            ? 'Synthetic post classifier regression fixture'
            : 'Synthetic autotagger regression fixture'),
      body: fixture.state,
      ...(rss ? { rss_media_type: 'article' } : {}),
    },
    candidate_snapshot: candidates.map(({ key, title, body, name }) => ({
      key,
      title,
      body,
      ...(suite === 'autotagger-agent'
        ? { syntheticTopicSlug: key }
        : { acceptableBands: fixture.expected[name]!.acceptableBands }),
    })),
    expected_labels: positive.map(({ key }) => key),
    priority: highImpact ? 'high' : post || suite === 'community-moderation' ? 'medium' : 'low',
  }
}

function storyChoiceCase({ incoming, candidates, expected }: StoryChoiceGoldenFixture) {
  return {
    input_snapshot: {
      title: incoming.title,
      body: incoming.body,
      rss_feed_title: incoming.feedTitle,
      published_at: incoming.publishedAt,
    },
    candidate_snapshot: candidates.map(candidate => ({
      ...candidate,
      candidateKind: 'rss_feed_item',
    })),
    expected_labels: [expected],
    priority: 'medium',
  }
}

// Insert each set and its cases together. A rerun leaves curator edits intact and never admits pilots.
export async function seedGoldenEvals(ids = setIds) {
  const topics = autotaggerGoldenFixtures.map(fixture => goldenCase(fixture, 'autotagger-agent'))
  const tagging = autotaggerGoldenFixtures.map(fixture => goldenCase(fixture, 'tagging'))
  const posts = postClassifierGoldenFixtures.map(fixture => goldenCase(fixture, 'post-classifier'))
  const community = communityModerationGoldenFixtures.map(fixture =>
    goldenCase(fixture, 'community-moderation'),
  )
  const stories = storyChoiceGoldenFixtures.map(storyChoiceCase)
  const total = topics.length + tagging.length + posts.length + community.length + stories.length
  if (total > 100) throw new RangeError('Golden eval seed exceeds 100 cases')
  const suites = [
    { id: ids['autotagger-agent'], slug: 'autotagger-agent', kind: 'topics', cases: topics },
    { id: ids.tagging, slug: 'tagging', kind: 'classifier', cases: tagging },
    { id: ids['post-classifier'], slug: 'post-classifier', kind: 'classifier', cases: posts },
    {
      id: ids['community-moderation'],
      slug: COMMUNITY_MODERATION_CLASSIFIER_SLUG,
      kind: 'classifier',
      cases: community,
    },
    {
      id: ids['story-clustering'],
      slug: STORY_CLUSTERING_CLASSIFIER_SLUG,
      kind: 'story_choice',
      cases: stories,
    },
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
