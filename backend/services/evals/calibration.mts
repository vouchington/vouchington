import { beginTransaction, write } from '@data-stores/psql'
import { getEmbeddingThreshold } from '@services/embeddings/thresholds'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { authorizeEvalScope } from './authorization.mts'
import { evalLimits, getEvalConfig } from './config.mts'
import { candidates, model, source, type Field, type Candidate } from './calibration-sampling.mts'

const floors = {
  story_distance: 0.8,
  topic_distance: 0.85,
  search_distance: 0.8,
  spam_similarity: 0.98,
  ban_evasion_similarity: 0.99,
}

export type CalibrationAction = {
  field: Field
  action: 'read' | 'sample' | 'label' | 'apply'
  id?: string
  label?: 'same' | 'different' | 'skip'
  threshold?: number
}

async function sample(actor: string, field: Field) {
  const pairs = await candidates(field)
  assert(pairs.length, 409, 'No embedded items available')
  await using query = await beginTransaction()
  const {
    rows: [set],
  } = await query<{ id: string }>(sql`/* ensureCalibrationSet */
 INSERT INTO eval_sets(calibration_field,created_by_id,precision_floor)
 VALUES (${field},${actor},${floors[field]}) ON CONFLICT(calibration_field)
 DO UPDATE SET calibration_field=excluded.calibration_field RETURNING id`)
  const snapshot = JSON.stringify(pairs.map(pair => ({ ...pair, model })))
  await query(sql`/* replaceCalibrationSample */
 MERGE INTO eval_cases e USING jsonb_array_elements(${snapshot}::jsonb) AS sampled(pair)
 ON e.eval_set_id=${set!.id} AND e.candidate_snapshot->0->>'anchor'=pair->>'anchor'
 AND e.candidate_snapshot->0->>'target'=pair->>'target'
 AND e.candidate_snapshot->0->'first_hash'=pair->'first_hash'
 AND e.candidate_snapshot->0->'second_hash'=pair->'second_hash'
 WHEN MATCHED THEN UPDATE SET archived_at=NULL, candidate_snapshot=jsonb_build_array(pair),
 expected_labels=CASE WHEN e.expected_labels[1]='skip' THEN '{}'::text[] ELSE e.expected_labels END
 WHEN NOT MATCHED BY TARGET THEN INSERT
 (eval_set_id,input_snapshot,source_visibility,expected_labels,priority,is_required,added_by_id,candidate_snapshot)
 VALUES (${set!.id},'{"title":"","body":""}','custom','{}','medium',false,${actor},jsonb_build_array(pair))
 WHEN NOT MATCHED BY SOURCE AND e.eval_set_id=${set!.id}
 AND e.expected_labels[1] IN ('same','different')
 THEN UPDATE SET archived_at=coalesce(e.archived_at,CURRENT_TIMESTAMP)
 WHEN NOT MATCHED BY SOURCE AND e.eval_set_id=${set!.id} THEN DELETE`)
  // Reserve one sample of displaced human verdicts. Never count these as current retrievals.
  const reserve = getEvalConfig().maxCases
  await query(sql`/* trimDisplacedCalibrationLabels */
 WITH retained AS MATERIALIZED (
   SELECT id FROM eval_cases WHERE eval_set_id=${set!.id} AND archived_at IS NOT NULL
   ORDER BY archived_at DESC,id DESC LIMIT ${reserve}
 )
 DELETE FROM eval_cases WHERE id IN (
   SELECT displaced.id FROM eval_cases displaced
   WHERE displaced.eval_set_id=${set!.id} AND displaced.archived_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM retained WHERE retained.id=displaced.id)
   ORDER BY displaced.id LIMIT ${2 * evalLimits.max_cases.maxValue}
 )`)
  await query.commit()
}

type Row = Omit<Candidate, 'anchor' | 'target'> & {
  id: string
  left_text: string
  right_text: string
  label: string | null
  stale: boolean
}

export async function calibration(actor: string, input: CalibrationAction) {
  await authorizeEvalScope(actor, null)
  const { field, action, id, label } = input
  assert(Object.hasOwn(floors, field), 400, 'Unknown threshold')
  if (action === 'sample') await sample(actor, field)
  const { table, text, extra } = source(field)
  const items = `(SELECT id, left(${text},1500) AS content,encode(gemini_embedding_2_content_sha256,'hex') AS digest,gemini_embedding_2_embedding AS embedding FROM ${table}
 WHERE deleted_at IS NULL ${extra})`
  if (action === 'label') {
    assert(id && label, 400, 'Choose a case and label')
    const statement = sql`/* labelCalibrationCase */
 UPDATE eval_cases e SET expected_labels=ARRAY[${label}::text]
 FROM eval_sets s, `
    statement.append(`${items} a, ${items} b`)
    statement.append(sql`
 WHERE s.id=e.eval_set_id AND s.calibration_field=${field} AND e.id=${id} AND e.archived_at IS NULL
 AND e.candidate_snapshot->0->'model'=${JSON.stringify(model)}::jsonb
 AND a.id=(e.candidate_snapshot->0->>'anchor')::uuid AND b.id=(e.candidate_snapshot->0->>'target')::uuid
 AND a.digest=e.candidate_snapshot->0->>'first_hash' AND b.digest=e.candidate_snapshot->0->>'second_hash'
 AND a.embedding IS NOT NULL AND b.embedding IS NOT NULL`)
    const result = await write(statement)
    assert(result.rowCount, 404, 'Case unavailable')
  }
  const current = getEmbeddingThreshold(field)
  const {
    rows: [set],
  } = await write<{ id: string; precision_floor: number }>(sql`/* calibrationSet */
 SELECT id,precision_floor FROM eval_sets WHERE calibration_field=${field}`)
  if (!set) return { current, floor: floors[field], setId: null, rows: [] as Row[] }
  const { rows } = await write<Row>(
    sql`/* calibrationCases */
 WITH cases AS (SELECT id,expected_labels[1] AS label,candidate_snapshot->0 AS pair
 FROM eval_cases WHERE eval_set_id=${set.id} AND archived_at IS NULL ORDER BY id LIMIT ${getEvalConfig().maxCases})
 SELECT e.id,e.label,a.content AS left_text,b.content AS right_text,
 a.embedding <=> b.embedding AS distance,(pair->>'rank')::int AS rank,(pair->>'hint')::boolean AS hint,
 (pair->'model' IS DISTINCT FROM ${JSON.stringify(model)}::jsonb
 OR pair->>'first_hash' IS DISTINCT FROM a.digest OR pair->>'second_hash' IS DISTINCT FROM b.digest) AS stale
 FROM cases e JOIN `
      .append(items)
      .append(" a ON a.id=(pair->>'anchor')::uuid JOIN ")
      .append(items).append(` b ON b.id=(pair->>'target')::uuid
 WHERE a.embedding IS NOT NULL AND b.embedding IS NOT NULL ORDER BY e.id`),
  )
  const cutoff = field.endsWith('_similarity') ? 1 - current : current
  return {
    current,
    floor: set.precision_floor,
    setId: set.id,
    rows: rows
      .filter(row => Number.isFinite(row.distance))
      .toSorted((a, b) => Math.abs(a.distance - cutoff) - Math.abs(b.distance - cutoff)),
  }
}
