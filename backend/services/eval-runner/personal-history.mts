import { write } from '@data-stores/psql'

// The submission UUIDv7 survives publication, unlike the worker's run ID.
export function runReference(id: string) {
  const milliseconds = Number.parseInt(id.slice(0, 13).replace('-', ''), 16)
  return new Date(milliseconds).toISOString().replace('T', ' ')
}

export function suiteLabel(slug: string, created: string) {
  return [slug.replaceAll('-', ' ').trim(), created].filter(Boolean).join(' · ')
}

// Read active and published runs in one snapshot so publication cannot hide or
// duplicate a job. Return counts only, never worker progress or provider output.
export async function recentPersonalRuns(currentUserId: string, communityId: string) {
  const { rows } = await write<{
    id: string
    slug: string
    created: string
    set_id: string
    model: string
    status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'
    passed: number
    failed: number
    errors: number
  }>(
    `/* recentPersonalRuns */
 WITH recent AS (
   SELECT j.id AS job_id, j.id, j.eval_set_id, CASE WHEN j.revision=0 THEN 'queued' ELSE 'running' END AS status,
     j.progress->'arms'->0->>'model' AS model
   FROM eval_jobs j JOIN eval_sets s ON s.id=j.eval_set_id
   WHERE j.requested_by_id=$1 AND s.community_id=$2 AND j.byo_key_id IS NOT NULL
   UNION ALL
   SELECT r.job_id, r.id, r.eval_set_id, r.status::text, NULL FROM eval_runs r
   WHERE r.requested_by_id=$1 AND r.community_id=$2 AND r.byo_key_id IS NOT NULL AND r.job_id IS NOT NULL
   ORDER BY id DESC LIMIT 10
 )
 SELECT cl.slug,to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.MS"Z"') AS created,r.job_id AS id,r.eval_set_id AS set_id,r.status,coalesce(r.model,arm.model) AS model,
   counts.passed, counts.failed, counts.errors
 FROM recent r JOIN eval_sets s ON s.id=r.eval_set_id JOIN classifiers cl ON cl.id=s.classifier_id LEFT JOIN eval_run_arms arm ON arm.eval_run_id=r.id
 CROSS JOIN LATERAL (
   SELECT (count(*) FILTER (WHERE a.has_passed AND a.error_kind IS NULL))::int AS passed,
     (count(*) FILTER (WHERE NOT a.has_passed AND a.error_kind IS NULL))::int AS failed,
     count(a.error_kind)::int AS errors
   FROM eval_attempts a WHERE a.eval_run_arm_id=arm.id
 ) counts
 ORDER BY r.id DESC LIMIT 10`,
    [currentUserId, communityId],
  )
  return rows.map(({ slug, created, ...run }) => ({
    ...run,
    label: suiteLabel(slug, created),
    reference: runReference(run.id),
  }))
}
