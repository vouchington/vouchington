import type { QueryExecutor } from '@data-stores/psql'

export function listRetainedRelationPage(
  query: QueryExecutor,
  relationTable: string,
  values: [string, string, number],
) {
  switch (relationTable) {
    case 'relation__post__category__topic':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__post__category__topic candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__post__category__topic_alias':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__post__category__topic_alias candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__post__related__post':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__post__related__post candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__post__related__url':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__post__related__url candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__rss_feed_item__category__topic':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__rss_feed_item__category__topic candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__rss_feed_item__category__topic_alias':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__rss_feed_item__category__topic_alias candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__category__topic':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__category__topic candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__faq__post':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__faq__post candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__faq__url':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__faq__url candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__guide__url':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__guide__url candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__landing_page__url':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__landing_page__url candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__publisher_type__topic':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__publisher_type__topic candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__related__post':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__related__post candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__related__topic':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__related__topic candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__related__url':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__related__url candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__topic__terms_of_service__url':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__topic__terms_of_service__url candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    case 'relation__user__category__topic':
      return query<{ subject_id: string; id: string }>(
        `/* listRetainedRelationCleanupCandidates */
           SELECT candidate.subject_id, candidate.id FROM retained_relation__user__category__topic candidate
           WHERE (candidate.subject_id, candidate.id) > ($1::uuid, $2::uuid)
           ORDER BY candidate.subject_id, candidate.id LIMIT $3`,
        values,
      )
    default:
      throw new RangeError(`Unknown elected relation table: ${relationTable}`)
  }
}
