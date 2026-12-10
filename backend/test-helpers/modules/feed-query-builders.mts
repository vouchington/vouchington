import sql from 'sql-template-strings'

export function buildStoryMemberProbeInputs() {
  return {
    storyIdSql: sql`item.story_id`,
    itemScoreSql: sql`COALESCE(item.votes_score_sort, 0)`,
    itemIdSql: sql`item.id`,
    memberEligibility: sql`TRUE`,
  }
}
