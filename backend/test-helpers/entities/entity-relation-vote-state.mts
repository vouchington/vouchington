import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

type PostCategoryVoteState = { votes_score_net: number; user_id: string; score: number }

export async function getTestPostCategoryVoteState(
  entityRelationId: string,
  options: QueryOptions,
): Promise<PostCategoryVoteState | null> {
  const { rows } = await write<PostCategoryVoteState>(
    sql`/* getTestPostCategoryVoteState */
      SELECT relation.votes_score_net, vote.user_id, vote.score
      FROM relation__post__category__topic relation
      JOIN relation__post__category__topic__votes vote ON vote.entity_relation_id = relation.id
      WHERE relation.id = ${entityRelationId}`,
    options,
  )
  return rows[0] ?? null
}
