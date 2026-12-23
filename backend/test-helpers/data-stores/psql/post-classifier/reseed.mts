import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { runSeedInside } from '../classifiers-seed.mts'
import { getPostClassifierSeedState } from './seed.mts'

/**
 * Runs the seed over a database seeded before the Gemini switch: a Luna revision whose seed-written
 * bounds are 0.25 and 0.75. Nothing commits.
 */
export async function reseedPostClassifierFromLuna(statements: string) {
  await using query = await beginTransaction()
  await query(sql`/* deactivatePostClassifierPromptForReseedTest */
    UPDATE classifier_prompt_versions SET deactivated_at = CURRENT_TIMESTAMP
    WHERE classifier_id = (SELECT id FROM classifiers WHERE slug = 'post-classifier')
      AND activated_at IS NOT NULL AND deactivated_at IS NULL AND deleted_at IS NULL
  `)
  await query(sql`/* insertPostClassifierLunaPromptForReseedTest */
    INSERT INTO classifier_prompt_versions (
      classifier_id, prompt, model_class, model_version,
      default_lower_threshold, default_upper_threshold, activated_at, created_by_id
    )
    SELECT classifier_id, prompt, 'openai/luna', '6', 0.2500, 0.7500, CURRENT_TIMESTAMP,
      created_by_id
    FROM classifier_prompt_versions
    WHERE classifier_id = (SELECT id FROM classifiers WHERE slug = 'post-classifier')
    ORDER BY deactivated_at DESC NULLS LAST, id DESC
    LIMIT 1
  `)
  await query(sql`/* insertPostClassifierLunaThresholdsForReseedTest */
    INSERT INTO classifier_candidate_thresholds (
      classifier_id, candidate_id, prompt_version_id,
      lower_threshold_override, upper_threshold_override, created_by_id
    )
    SELECT classifier.id, candidate.id, prompt.id, 0.2500, 0.7500, prompt.created_by_id
    FROM classifiers classifier
    JOIN classifier_prompt_versions prompt ON prompt.classifier_id = classifier.id
      AND prompt.activated_at IS NOT NULL AND prompt.deactivated_at IS NULL
    JOIN classifier_candidates candidate ON candidate.classifier_id = classifier.id
      AND candidate.deleted_at IS NULL AND candidate.community_id IS NULL
    WHERE classifier.slug = 'post-classifier'
  `)
  const before = await getPostClassifierSeedState(query)
  await runSeedInside(query, statements)
  const after = await getPostClassifierSeedState(query)
  await runSeedInside(query, statements)
  return { before, after, again: await getPostClassifierSeedState(query) }
}

/**
 * Leaves the active revision with an outdated seed-written bound on one label and a staff bound on
 * another, then runs the seed. Nothing commits.
 */
export async function reseedPostClassifierOverOutdatedBounds(
  statements: string,
  outdated: { topicSlug: string; upper: number },
  staff: { topicSlug: string; upper: number; userId: string },
) {
  await using query = await beginTransaction()
  await runSeedInside(query, statements)
  const seeded = await getPostClassifierSeedState(query)
  const bySlug = new Map(seeded.candidates.map(row => [row.topicSlug, row]))
  for (const [change, authorId] of [
    [outdated, null],
    [staff, staff.userId],
  ] as const) {
    const candidate = bySlug.get(change.topicSlug)!
    await query(sql`/* deactivatePostClassifierThresholdForReseedTest */
      UPDATE classifier_candidate_thresholds SET deactivated_at = CURRENT_TIMESTAMP
      WHERE id = ${candidate.thresholdId}
    `)
    await query(sql`/* insertPostClassifierThresholdForReseedTest */
      INSERT INTO classifier_candidate_thresholds (
        classifier_id, candidate_id, prompt_version_id,
        lower_threshold_override, upper_threshold_override, created_by_id
      )
      SELECT classifier_id, candidate_id, prompt_version_id, lower_threshold_override,
        ${change.upper}, COALESCE(${authorId}::uuid, created_by_id)
      FROM classifier_candidate_thresholds WHERE id = ${candidate.thresholdId}
    `)
  }
  await runSeedInside(query, statements)
  return { seeded, after: await getPostClassifierSeedState(query) }
}
