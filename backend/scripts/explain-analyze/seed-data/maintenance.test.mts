import { describe, expect, it } from 'vitest'
import {
  ANALYZE_TARGETS,
  SEEDED_ROW_COUNT_TARGETS,
  buildSeededRowCountQuery,
} from './maintenance.mts'

describe('EXPLAIN ANALYZE seed maintenance', () => {
  it('counts generated RSS feed items by seeded GUID', () => {
    const target = SEEDED_ROW_COUNT_TARGETS.find(({ table }) => table === 'rss_feed_item_guids')

    if (!target) throw new Error('Missing rss_feed_item_guids row count target')

    expect(buildSeededRowCountQuery(target)).toEqual({
      text: '/* printSeedRowCounts */ SELECT COUNT(*)::text AS count FROM "rss_feed_item_guids" WHERE "guid"::text LIKE $1',
      values: ['seed-item-guid-%'],
    })
    expect(ANALYZE_TARGETS).toContain('rss_feed_items')
  })

  it('analyzes and reports the RSS feed item source join table', () => {
    expect(ANALYZE_TARGETS).toContain('rss_feed_item_sources')
    expect(SEEDED_ROW_COUNT_TARGETS).toContainEqual({
      table: 'rss_feed_item_sources',
      column: 'rss_feed_id',
    })
  })

  it('analyzes and reports individual cards', () => {
    expect(ANALYZE_TARGETS).toContain('individual_cards')
    expect(SEEDED_ROW_COUNT_TARGETS).toContainEqual({
      table: 'individual_cards',
      column: 'id',
    })
  })

  it('analyzes and reports committed admission reservations for their retained post lookup', () => {
    expect(ANALYZE_TARGETS).toContain('post_admission_reservations')
    expect(SEEDED_ROW_COUNT_TARGETS).toContainEqual({
      table: 'post_admission_reservations',
      column: 'route',
      pattern: 'explain-admission',
    })
  })

  it('analyzes and reports topic import attempts for retention cleanup', () => {
    expect(ANALYZE_TARGETS).toContain('user_topic_import_attempts')
    expect(SEEDED_ROW_COUNT_TARGETS).toContainEqual({
      table: 'user_topic_import_attempts',
      column: 'intent_sha256',
      pattern: '000%',
    })
  })

  it('analyzes and reports individual rewards program point valuations', () => {
    expect(ANALYZE_TARGETS).toContain('individual_rewards_program_point_valuations')
    expect(SEEDED_ROW_COUNT_TARGETS).toContainEqual({
      table: 'individual_rewards_program_point_valuations',
      column: 'id',
    })
  })

  it('settles community search statistics and visibility before the first capture', () => {
    expect(ANALYZE_TARGETS).toEqual(
      expect.arrayContaining([
        'communities',
        'community_members',
        'community_post_reviews',
        'community_list_rss_feeds',
      ]),
    )
  })

  it('analyzes and reports the seeded spending category tables', () => {
    const targets = [
      { table: 'spending_entries', column: 'id' },
      { table: 'households', column: 'id' },
      { table: 'household_members', column: 'household_id' },
      { table: 'spending_category_topics', column: 'topic_id' },
    ]

    for (const target of targets) {
      expect(ANALYZE_TARGETS).toContain(target.table)
      expect(SEEDED_ROW_COUNT_TARGETS).toContainEqual(target)
    }
  })

  it('analyzes and reports seeded copyright notices and their retained identities', () => {
    expect(ANALYZE_TARGETS).toContain('copyright_notices')
    expect(ANALYZE_TARGETS).toContain('retained_copyright_notice_identities')
    expect(SEEDED_ROW_COUNT_TARGETS).toContainEqual({
      table: 'copyright_notices',
      column: 'id',
    })
  })
})
