import {
  beginTransaction,
  write,
  type OwnedTransaction,
  type QueryExecutor,
} from '@data-stores/psql'
import { runConfigDrivenStatementsInTransaction } from '@vouchington/postgres'
import sql from 'sql-template-strings'

// Package-local substitute for @voucha/test-helpers' classifier fixtures (same workspace-cycle
// rationale as users.mts above): @data-stores/psql's own config-driven migration tests cannot
// depend on @services/classifiers or @voucha/test-helpers, so this reads the seeded
// classifiers/classifier_prompt_versions/agents state directly. Uses `write` (the primary pool),
// not `read`, so a SELECT immediately following runConfigDrivenStatementsInTransaction in the same
// test never races replica replay lag -- mirrors getActiveClassifierConfigurationBySlugFromPrimary
// (backend/services/classifiers/get-active-classifier-configuration.mts), which cannot be imported
// here for the same cycle reason. Do not export this outside @data-stores/psql -- use
// @voucha/test-helpers/data-stores/psql/classifiers (createClassifierFixture) in every other
// package.

export async function getLocalClassifierBySlug(slug: string): Promise<{
  id: string
  activated_at: Date | null
  deactivated_at: Date | null
} | null> {
  const { rows } = await write<{
    id: string
    activated_at: Date | null
    deactivated_at: Date | null
  }>(
    sql`/* getLocalClassifierBySlug */ SELECT id, activated_at, deactivated_at FROM classifiers WHERE slug = ${slug}`,
  )
  return rows[0] ?? null
}

export async function listLocalActiveClassifierPromptVersions(
  classifierId: string,
): Promise<{ id: string; model_class: string; model_version: string | null; prompt: string }[]> {
  const { rows } = await write<{
    id: string
    prompt: string
    model_version: string | null
    model_class: string
  }>(sql`/* listLocalActiveClassifierPromptVersions */
    SELECT id, prompt, model_class, model_version FROM classifier_prompt_versions
    WHERE classifier_id = ${classifierId}
      AND activated_at IS NOT NULL AND deactivated_at IS NULL
  `)
  return rows
}

// Proves a system-user reclaim generator did NOT also grant the reclaimed user an agents row --
// used by seed generators (like 0635-00-02-seed-tagging-classifier) that intentionally seed only a
// system user, not an agent.
export async function countLocalAgentsForSystemUsername(username: string): Promise<number> {
  const { rows } = await write<{ count: number }>(
    sql`/* countLocalAgentsForSystemUsername */
    SELECT COUNT(*)::int AS count
    FROM agents a
    JOIN users u ON u.id = a.system_user_id
    WHERE u.username = ${username}
  `,
  )
  return rows[0]?.count ?? 0
}

type LocalClassifierSeedFacts = {
  candidate_kind: string
  stored_candidates: number
  active_prompts: number
  prompt: string | null
  model_version: string | null
  default_lower_threshold: string | null
  default_upper_threshold: string | null
  created_by_username: string | null
}

// The seeded shape of a classifier: its candidate kind, its stored candidates (none for a
// community_prompt classifier) and the one active prompt revision with its default thresholds.
export async function getLocalClassifierSeedFacts(slug: string): Promise<LocalClassifierSeedFacts> {
  const { rows } = await write<LocalClassifierSeedFacts>(
    sql`/* getLocalClassifierSeedFacts */
    SELECT classifier.candidate_kind::text,
      (SELECT COUNT(*)::int FROM classifier_candidates
        WHERE classifier_id = classifier.id) AS stored_candidates,
      (SELECT COUNT(*)::int FROM classifier_prompt_versions active
        WHERE active.classifier_id = classifier.id AND active.activated_at IS NOT NULL
          AND active.deactivated_at IS NULL AND active.deleted_at IS NULL) AS active_prompts,
      prompt.prompt, prompt.model_version,
      prompt.default_lower_threshold::text, prompt.default_upper_threshold::text,
      actor.username AS created_by_username
    FROM classifiers classifier
    LEFT JOIN classifier_prompt_versions prompt ON prompt.classifier_id = classifier.id
      AND prompt.activated_at IS NOT NULL AND prompt.deactivated_at IS NULL
      AND prompt.deleted_at IS NULL
    LEFT JOIN users actor ON actor.id = classifier.created_by_id
    WHERE classifier.slug = ${slug}
  `,
  )
  return rows[0]!
}

/** Runs a seed the way a deploy does, inside `query`'s transaction, so the caller can roll it back. */
export async function runSeedInside(query: OwnedTransaction, statements: string): Promise<void> {
  await runConfigDrivenStatementsInTransaction(statements, {
    beginTransaction: async () =>
      Object.assign((text: string) => query(text), {
        commit: async () => {},
        [Symbol.asyncDispose]: async () => {},
      }) as unknown as OwnedTransaction,
  })
}

type SeededThresholdFacts = {
  model_class: string
  model_version: string | null
  lower: number
  upper: number
  active_prompts: number
  prompt_version_id: string
  prompt: string
}

/**
 * Puts a classifier back on the Luna revision an earlier seed wrote, runs the seed over it twice,
 * and returns the state before and after. Nothing commits, so other tests never see the old state.
 */
export async function reseedFromLunaRevision(
  slug: string,
  statements: string,
  old: { lower: number; upper: number },
): Promise<{ before: SeededThresholdFacts; after: SeededThresholdFacts[] }> {
  await using query = await beginTransaction()
  await query(sql`/* deactivateSeededPromptForReseedTest */
    UPDATE classifier_prompt_versions SET deactivated_at = CURRENT_TIMESTAMP
    WHERE classifier_id = (SELECT id FROM classifiers WHERE slug = ${slug})
      AND activated_at IS NOT NULL AND deactivated_at IS NULL AND deleted_at IS NULL
  `)
  await query(sql`/* insertLunaPromptForReseedTest */
    INSERT INTO classifier_prompt_versions (
      classifier_id, prompt, model_class, model_version,
      default_lower_threshold, default_upper_threshold, activated_at, created_by_id
    )
    SELECT classifier_id, prompt, 'openai/luna', '6', ${old.lower}, ${old.upper},
      CURRENT_TIMESTAMP, created_by_id
    FROM classifier_prompt_versions
    WHERE classifier_id = (SELECT id FROM classifiers WHERE slug = ${slug})
    ORDER BY deactivated_at DESC NULLS LAST, id DESC
    LIMIT 1
  `)
  const before = await readSeededThresholdFacts(slug, query)
  const after: SeededThresholdFacts[] = []
  for (let run = 0; run < 2; run += 1) {
    await runSeedInside(query, statements)
    after.push(await readSeededThresholdFacts(slug, query))
  }
  return { before, after }
}

async function readSeededThresholdFacts(
  slug: string,
  query: QueryExecutor,
): Promise<SeededThresholdFacts> {
  const { rows } = await query<SeededThresholdFacts>(sql`/* readSeededThresholdFacts */
    SELECT prompt.id AS prompt_version_id, prompt.prompt, prompt.model_class, prompt.model_version,
      prompt.default_lower_threshold::float8 AS lower,
      prompt.default_upper_threshold::float8 AS upper,
      (count(*) OVER ())::int AS active_prompts
    FROM classifiers classifier
    JOIN classifier_prompt_versions prompt ON prompt.classifier_id = classifier.id
      AND prompt.activated_at IS NOT NULL AND prompt.deactivated_at IS NULL
      AND prompt.deleted_at IS NULL
    WHERE classifier.slug = ${slug}
  `)
  return rows[0]!
}
