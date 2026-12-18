import { conflictOnSerializationFailure } from '@modules/utils/serialization-conflict'
import { beginTransaction, write } from '@data-stores/psql'
import { getEmbeddingThreshold } from '@services/embeddings/thresholds'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { authorizeEvalScope, type EvalActor } from './authorization.mts'
import { evalLimits, getEvalConfig } from './config.mts'
import {
  candidates,
  currentEmbedding,
  model,
  source,
  type Field,
  type Candidate,
} from './calibration-sampling.mts'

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

async function sample(actor: string, field: Field, start: typeof beginTransaction) {
  const pairs = await candidates(field)
  assert(pairs.length, 409, 'No embedded items available')
  await using query = await start({ serializable: true })
  await query(sql`/* ensureCalibrationSet */
 INSERT INTO eval_sets(calibration_field,created_by_id,precision_floor)
 VALUES (${field},${actor},${floors[field]}) ON CONFLICT(calibration_field) DO NOTHING`)
  const {
    rows: [set],
  } = await query<{ id: string }>(sql`/* calibrationSampleSet */
 SELECT id FROM eval_sets WHERE calibration_field=${field}`)
  assert(set, 409, 'Calibration set unavailable')
  await query(sql`/* replaceCalibrationSample */
 MERGE INTO eval_cases e USING unnest(
 ${pairs.map(p => p.anchor)}::uuid[], ${pairs.map(p => p.target)}::uuid[],
 ${pairs.map(p => p.first_hash)}::bytea[], ${pairs.map(p => p.second_hash)}::bytea[],
 ${pairs.map(p => p.rank)}::integer[], ${pairs.map(p => p.hint)}::boolean[]
 ) AS pair(anchor,target,first_hash,second_hash,rank,hint)
 ON e.eval_set_id=${set.id} AND e.calibration_anchor=pair.anchor AND e.calibration_target=pair.target
 AND e.calibration_anchor_hash=pair.first_hash AND e.calibration_target_hash=pair.second_hash
 WHEN MATCHED THEN UPDATE SET archived_at=NULL, calibration_model=${model},
 calibration_rank=pair.rank, calibration_is_match_hint=pair.hint,
 expected_labels=CASE WHEN e.expected_labels[1]='skip' THEN '{}'::text[] ELSE e.expected_labels END
 WHEN NOT MATCHED BY TARGET THEN INSERT
 (eval_set_id,input_snapshot,source_visibility,expected_labels,priority,is_required,added_by_id,
 calibration_anchor,calibration_target,calibration_anchor_hash,calibration_target_hash,calibration_model,calibration_rank,calibration_is_match_hint)
 VALUES (${set.id},'{"title":"","body":""}','custom','{}','medium',false,${actor},
 pair.anchor,pair.target,pair.first_hash,pair.second_hash,${model},pair.rank,pair.hint)
 WHEN NOT MATCHED BY SOURCE AND e.eval_set_id=${set.id}
 AND e.expected_labels[1] IN ('same','different')
 THEN UPDATE SET archived_at=coalesce(e.archived_at,CURRENT_TIMESTAMP)
 WHEN NOT MATCHED BY SOURCE AND e.eval_set_id=${set.id} THEN DELETE`)
  // Reserve one sample of displaced human verdicts. Never count these as current retrievals.
  const reserve = getEvalConfig().maxCases
  await query(sql`/* trimDisplacedCalibrationLabels */
 WITH retained AS (
   SELECT id FROM eval_cases WHERE eval_set_id=${set.id} AND archived_at IS NOT NULL
   ORDER BY archived_at DESC,id DESC LIMIT ${reserve}
 )
 DELETE FROM eval_cases WHERE id IN (
   SELECT displaced.id FROM eval_cases displaced
   WHERE displaced.eval_set_id=${set.id} AND displaced.archived_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM retained WHERE retained.id=displaced.id)
   ORDER BY displaced.id LIMIT ${2 * evalLimits.max_cases.maxValue}
 )`)
  await query.commit()
}

type Row = Pick<Candidate, 'distance' | 'rank' | 'hint'> & {
  id: string
  left_text: string
  right_text: string
  label: string | null
  stale: boolean
}

export async function calibration(
  actor: EvalActor,
  input: CalibrationAction,
  start = beginTransaction,
) {
  await authorizeEvalScope(actor, null)
  const { field, action, id, label } = input
  assert(Object.hasOwn(floors, field), 400, 'Unknown threshold')
  if (action === 'sample') {
    const conflict = 'Calibration sample changed. Please retry.'
    try {
      await conflictOnSerializationFailure(() => sample(actor.id, field, start), conflict)
    } catch (err) {
      // Concurrent MERGE inserts can reach the unique key before serialization fails.
      if (
        err instanceof Error &&
        'constraint' in err &&
        err.constraint === 'uq_eval_cases__calibration_pair' &&
        'code' in err &&
        err.code === '23505'
      )
        assert(false, 409, conflict)
      throw err
    }
  }
  const { table, text, extra } = source(field)
  const items = `(SELECT id, left(${text},1500) AS content,gemini_embedding_2_input_sha256 AS digest,gemini_embedding_2_embedding AS embedding FROM ${table}
 WHERE deleted_at IS NULL AND ${currentEmbedding} ${extra})`
  if (action === 'label') {
    assert(id && label, 400, 'Choose a case and label')
    const statement = sql`/* labelCalibrationCase */
 UPDATE eval_cases e SET expected_labels=ARRAY[${label}::text]
 FROM eval_sets s, `
    statement.append(`${items} a, ${items} b`)
    statement.append(sql`
 WHERE s.id=e.eval_set_id AND s.calibration_field=${field} AND e.id=${id} AND e.archived_at IS NULL
 AND e.calibration_model=${model}
 AND a.id=e.calibration_anchor AND b.id=e.calibration_target
 AND a.digest=e.calibration_anchor_hash AND b.digest=e.calibration_target_hash`)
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
 WITH cases AS (SELECT id,expected_labels[1] AS label,calibration_anchor,calibration_target,calibration_anchor_hash,calibration_target_hash,calibration_model,calibration_rank,calibration_is_match_hint
 FROM eval_cases WHERE eval_set_id=${set.id} AND archived_at IS NULL ORDER BY id LIMIT ${getEvalConfig().maxCases})
 SELECT e.id,e.label,a.content AS left_text,b.content AS right_text,
 a.embedding <=> b.embedding AS distance,e.calibration_rank AS rank,e.calibration_is_match_hint AS hint,
 (e.calibration_model IS DISTINCT FROM ${model}
 OR e.calibration_anchor_hash IS DISTINCT FROM a.digest OR e.calibration_target_hash IS DISTINCT FROM b.digest) AS stale
 FROM cases e JOIN `
      .append(items)
      .append(' a ON a.id=e.calibration_anchor JOIN ')
      .append(items).append(` b ON b.id=e.calibration_target
 ORDER BY e.id`),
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
