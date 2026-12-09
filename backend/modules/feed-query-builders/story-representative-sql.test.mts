import sql from 'sql-template-strings'
import { describe, expect, it } from 'vitest'
import { storyRepresentativeItemIdSql } from './story-representative-sql.mts'

describe('storyRepresentativeItemIdSql', () => {
  it('reads the official item by key, then walks the ranked members to the first eligible one', () => {
    const query = storyRepresentativeItemIdSql({
      storyIdSql: sql`outer_item.story_id`,
      memberAlias: 'story_member',
      memberEligibility: member => sql``.append(member).append(sql`.media_type = ${'article'}`),
    })

    expect(query.text).toMatch(/story_official\.official_rss_feed_item_id/)
    expect(query.text).toMatch(
      /ORDER BY COALESCE\(story_member\.votes_score_sort, 0\) DESC, story_member\.id DESC\s+LIMIT 1/,
    )
    expect(query.values).toEqual(['article', 'article'])
  })

  it('rejects an alias that is not a plain identifier', () => {
    expect(() =>
      storyRepresentativeItemIdSql({
        storyIdSql: sql`outer_item.story_id`,
        memberAlias: 'member; DROP TABLE stories',
        memberEligibility: () => sql`TRUE`,
      }),
    ).toThrow('Unsafe SQL alias')
  })
})
