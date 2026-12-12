import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import {
  listSeriesRelationships,
  resolveSeriesRelationship,
} from '@services/posts/experience-series-relationships'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const scenario = 'series-relationship-pages'
const follows = 'relation__user__follow__experience_series'
const subscriptions = 'relation__user__subscribe__experience_series'

export async function runSeriesRelationshipPages() {
  try {
    await using transaction = await beginTransaction()
    const {
      rows: [viewer],
    } = await transaction<{ id: string }>(
      `/* seedSeriesViewer */ INSERT INTO users (username) VALUES ($1) RETURNING id`,
      [`series-${randomUUID()}`],
    )
    assert.ok(viewer)
    // The reports have disappeared. All relationships are still manageable, even
    // with equal timestamps and overlapping follows and subscriptions.
    await transaction(
      `/* seedSeriesRelationships */
    WITH identities AS (
      INSERT INTO retained_post_identities (id) SELECT uuidv7() FROM generate_series(1,6000) RETURNING id
    ), series AS (
      INSERT INTO experience_series (id,author_user_id,is_anonymous)
      SELECT id,$1,false FROM identities RETURNING id
    ), numbered AS (SELECT id,row_number() OVER (ORDER BY id) AS n FROM series),
    followed AS (
      INSERT INTO relation__user__follow__experience_series(subject_id,object_id,created_at)
      SELECT $1,id,now() - (n / 10) * interval '1 second' FROM numbered WHERE n % 3 <> 0
    )
    INSERT INTO relation__user__subscribe__experience_series(subject_id,object_id,created_at)
    SELECT $1,id,now() - (n / 10) * interval '1 second' FROM numbered WHERE n % 3 <> 1`,
      [viewer.id],
    )
    await transaction(
      '/* analyzeSeriesRelationships */ ANALYZE relation__user__follow__experience_series, relation__user__subscribe__experience_series',
    )
    registerScenarioContract(scenario, {
      forbidSequentialScans: [follows, subscriptions],
      seededRows: { [follows]: 4000, [subscriptions]: 4000 },
      crossPartition: { posts: 'A series can have readable members across post partitions.' },
      expectations: [
        {
          kind: 'usesIndexes',
          queryContains: 'listSeriesRelationships',
          indexes: [
            'idx_relation__user__follow__experience_series__management_page',
            'idx_relation__user__subscrib__experienc_series__management_page',
          ],
          noSort: true,
          maxRows: 110,
        },
        {
          kind: 'usesIndexes',
          queryContains: 'resolveSeriesRelationship',
          indexes: [
            'idx_relation__user__follow__experience_series__management_key',
            'idx_relation__user__subscribe__experienc_series__management_key',
          ],
          anyOf: true,
          maxRows: 1,
        },
      ],
    })
    await runAndCapture(
      scenario,
      async () => {
        const db = { query: transaction }
        const first = await listSeriesRelationships(viewer.id, { limit: 25 }, db)
        const last = first.results.at(-1)
        assert.ok(last)
        const second = await listSeriesRelationships(
          viewer.id,
          { limit: 25, after: { timestamp: last.cursor_date, id: last.id } },
          db,
        )
        const rows = [...first.results, ...second.results]
        assert.equal(new Set(rows.map(row => row.id)).size, 50)
        const both = rows.find(row => row.followed_at && row.subscribed_at)
        assert.ok(both)
        const target = await resolveSeriesRelationship(viewer.id, both.id, 'follow', db)
        assert.ok(target)
        assert.equal(await resolveSeriesRelationship(viewer.id, both.id, 'subscribe', db), target)
      },
      undefined,
      undefined,
      {
        transaction,
        exactCapturedNames: [
          'listSeriesRelationships',
          'listSeriesRelationships',
          'resolveSeriesRelationship',
          'resolveSeriesRelationship',
        ],
      },
    )
  } finally {
    await write(
      '/* restoreSeriesRelationshipStats */ ANALYZE relation__user__follow__experience_series, relation__user__subscribe__experience_series',
    )
  }
}
