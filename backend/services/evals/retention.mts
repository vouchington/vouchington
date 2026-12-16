import { write } from '@data-stores/psql'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'
import { evalConfig, evalLimits, getEvalConfig } from './config.mts'

export async function listEvalRetentionPage(after: string, before: string) {
  const { runsPerSet } = getEvalConfig()
  const limit = getBoundedPositiveIntegerField(
    evalConfig,
    'retirement_set_page_size',
    evalLimits.retirement_set_page_size,
  )
  const { rows } = await write<{ id: string; needs_retirement: boolean }>(
    `/* listEvalRetentionPage */
     WITH sets AS MATERIALIZED (
       SELECT id FROM eval_sets WHERE id > $1 AND id < $2 ORDER BY id LIMIT $3
     )
     SELECT s.id, (pending.id IS NOT NULL OR excess.has_excess) AS needs_retirement
     FROM sets s
     LEFT JOIN LATERAL (
       SELECT id FROM eval_runs WHERE eval_set_id = s.id AND retirement_started_at IS NOT NULL
       ORDER BY retirement_started_at, id DESC LIMIT 1
     ) pending ON true
     LEFT JOIN LATERAL (
       SELECT count(*) > $4 AS has_excess FROM (
         SELECT id FROM eval_runs WHERE eval_set_id = s.id AND retirement_started_at IS NULL
         ORDER BY id DESC LIMIT $4 + 1
       ) recent
     ) excess ON pending.id IS NULL
     ORDER BY s.id`,
    [after, before, limit, runsPerSet],
  )
  const setIds: string[] = []
  for (const row of rows) if (row.needs_retirement) setIds.push(row.id)
  return {
    setIds,
    next: rows.length === limit ? rows.at(-1)!.id : undefined,
  }
}

export async function retireEvalSetPage(evalSetId: string): Promise<boolean> {
  const runId = await startEvalRunRetirement(evalSetId)
  if (!runId) return false
  const { attempts, verdicts, labels, arms, runs } = await deleteRetiredEvalRunPage(runId)
  return attempts + verdicts + labels + arms + runs > 0
}

/** Hiding a run is irreversible. Publication inserts the run and all children in one transaction. */
export async function startEvalRunRetirement(evalSetId: string) {
  const { runsPerSet } = getEvalConfig()
  const { rows } = await write<{ id: string }>(
    `/* startEvalRunRetirement */
     WITH pending AS MATERIALIZED (
       SELECT id FROM eval_runs WHERE eval_set_id = $1 AND retirement_started_at IS NOT NULL
       ORDER BY retirement_started_at, id DESC LIMIT 1
     ), started AS (
       UPDATE eval_runs SET retirement_started_at = statement_timestamp()
       WHERE retirement_started_at IS NULL AND id = (
         SELECT id FROM eval_runs WHERE eval_set_id = $1 AND retirement_started_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM pending)
           AND id < (
             SELECT min(recent.id::text)::uuid FROM (
               SELECT id FROM eval_runs WHERE eval_set_id = $1 AND retirement_started_at IS NULL
               ORDER BY id DESC LIMIT $2
             ) recent
           )
         ORDER BY id LIMIT 1
       ) RETURNING id
     )
     SELECT id FROM pending UNION ALL SELECT id FROM started`,
    [evalSetId, runsPerSet],
  )
  return rows[0]?.id
}

/** Drain one arm at a time. A hidden run cannot acquire new children. */
export async function deleteRetiredEvalRunPage(runId: string) {
  const limit = getBoundedPositiveIntegerField(
    evalConfig,
    'retirement_child_page_size',
    evalLimits.retirement_child_page_size,
  )
  const { rowCount: attempts } = await write(
    `/* deleteRetiredEvalAttempts */
     WITH attempt_page AS MATERIALIZED (
       SELECT id FROM eval_attempts WHERE eval_run_arm_id = (
         SELECT arm.id FROM eval_run_arms arm
         JOIN eval_runs r ON r.id = arm.eval_run_id
         WHERE r.id = $1 AND r.retirement_started_at IS NOT NULL
         ORDER BY arm.prompt_version_id LIMIT 1
       )
       ORDER BY eval_case_id, attempt_number LIMIT $2
     )
     DELETE FROM eval_attempts WHERE id = ANY (ARRAY(SELECT id FROM attempt_page)) RETURNING id`,
    [runId, limit],
  )
  if (attempts) return { attempts, verdicts: 0, labels: 0, arms: 0, runs: 0 }

  const verdicts = await deleteRetiredVerdictPage(runId, limit)
  if (verdicts) return { attempts: 0, verdicts, labels: 0, arms: 0, runs: 0 }

  // Match the label key and probe the page's heap locations to keep the delete scan bounded.
  const { rowCount: labels } = await write(
    `/* deleteRetiredEvalLabels */
     WITH retired AS MATERIALIZED (
       SELECT id FROM eval_runs WHERE id = $1 AND retirement_started_at IS NOT NULL
     ), label_page AS MATERIALIZED (
       SELECT ctid AS row_id, eval_run_id, eval_case_id, position FROM eval_run_case_labels
       WHERE eval_run_id = $1 AND EXISTS (SELECT 1 FROM retired)
         AND NOT EXISTS (SELECT 1 FROM eval_run_arms WHERE eval_run_id = $1 LIMIT 1)
       ORDER BY eval_case_id, position LIMIT $2
     )
     DELETE FROM eval_run_case_labels labels USING label_page
     WHERE labels.eval_run_id = label_page.eval_run_id AND labels.eval_case_id = label_page.eval_case_id
       AND labels.position = label_page.position
       AND labels.ctid = ANY (ARRAY(SELECT row_id FROM label_page))
     RETURNING labels.position`,
    [runId, limit],
  )
  if (labels) return { attempts: 0, verdicts: 0, labels, arms: 0, runs: 0 }

  return { attempts: 0, verdicts: 0, labels: 0, ...(await deleteDrainedEvalRunRows(runId)) }
}

async function deleteRetiredVerdictPage(runId: string, limit: number) {
  const { rowCount: verdicts } = await write(
    `/* deleteRetiredEvalVerdicts */
     WITH verdict_page AS (
       SELECT eval_run_arm_id, case_position, attempt_number FROM eval_run_arm_verdicts
       WHERE eval_run_arm_id = (
         SELECT arm.id FROM eval_run_arms arm
         JOIN eval_runs r ON r.id = arm.eval_run_id
         WHERE r.id = $1 AND r.retirement_started_at IS NOT NULL
         ORDER BY arm.prompt_version_id LIMIT 1
       )
       ORDER BY case_position, attempt_number LIMIT $2
     )
     DELETE FROM eval_run_arm_verdicts v USING verdict_page p
     WHERE v.eval_run_arm_id = p.eval_run_arm_id AND v.case_position = p.case_position
       AND v.attempt_number = p.attempt_number RETURNING 1`,
    [runId, limit],
  )
  return verdicts
}

async function deleteDrainedEvalRunRows(runId: string) {
  const { rows } = await write<{ arms: number; runs: number }>(
    `/* deleteDrainedEvalRunRows */
     WITH retired AS MATERIALIZED (
       SELECT id FROM eval_runs WHERE id = $1 AND retirement_started_at IS NOT NULL
     ), arm AS MATERIALIZED (
       SELECT id FROM eval_run_arms WHERE eval_run_id = (SELECT id FROM retired)
       ORDER BY prompt_version_id LIMIT 1
     ), removed_arm AS (
       DELETE FROM eval_run_arms
       WHERE id = (SELECT id FROM arm) AND NOT EXISTS (
         SELECT 1 FROM eval_attempts WHERE eval_run_arm_id = (SELECT id FROM arm) LIMIT 1
       ) AND NOT EXISTS (
         SELECT 1 FROM eval_run_arm_verdicts WHERE eval_run_arm_id = (SELECT id FROM arm) LIMIT 1
       ) RETURNING id
     ), removed_run AS (
       DELETE FROM eval_runs
       WHERE id = (SELECT id FROM retired) AND NOT EXISTS (SELECT 1 FROM arm)
         AND NOT EXISTS (
           SELECT 1 FROM eval_run_case_labels WHERE eval_run_id = $1 LIMIT 1
         ) RETURNING id
     )
     SELECT (SELECT count(*)::int FROM removed_arm) AS arms,
       (SELECT count(*)::int FROM removed_run) AS runs`,
    [runId],
  )
  return rows[0]!
}
