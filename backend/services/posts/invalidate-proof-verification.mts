import { isDeepStrictEqual } from 'node:util'
import type { TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { Post, UpdatePostChanges } from './types.mts'

// The caller holds the post writer lock, shared with upload and verification.
export async function invalidatePostProofVerification(
  postId: string,
  { query }: { query: TransactionQuery },
) {
  await query(sql`/* invalidatePostProofVerification */
    UPDATE post_proofs
    SET review_token = uuidv7(), verified_at = NULL, verified_by_id = NULL
    WHERE post_id = ${postId}`)
}

export function experienceProofFactsChanged(post: Post, changes: UpdatePostChanges): boolean {
  return (
    changes.experience_template_key !== post.experience_template_key ||
    !isDeepStrictEqual(experienceSubmissionFacts(changes.structured_data), post.structured_data)
  )
}

function experienceSubmissionFacts(input: unknown) {
  const {
    vertical: _vertical,
    schema_version: _schemaVersion,
    application_date,
    occurred_precision,
    attempt,
    credit_score_range,
    credit_limit,
    bonus_requirements,
    ...details
  } = input as Record<string, unknown>
  return {
    ...details,
    ...(application_date != null && {
      application_date,
      occurred_precision: occurred_precision ?? 'day',
    }),
    ...(attempt != null && { attempt }),
    ...(credit_score_range != null && { credit_score_range }),
    ...(credit_limit != null && { credit_limit }),
    ...(bonus_requirements != null && { bonus_requirements }),
  }
}
