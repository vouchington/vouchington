import assert from 'node:assert/strict'
import { beginTransaction, write } from '@data-stores/psql'
import { readProofExpiryCandidates } from '@services/posts/proof-expiry-candidates'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'

const COUNT = 10_000
const LIMIT = 100
const DEEP = 9_000
const operation = 'readProofExpiryCandidates'
const analyze =
  '/* analyzePostProofExpiry */ ANALYZE posts, moderation_cases, moderation_reports, post_proof_legal_holds'

export async function runPostProofExpiryScenarios() {
  try {
    await using query = await beginTransaction()
    await query(
      `/* seedProofExpiry:user */ INSERT INTO users (id, username) VALUES ($1::uuid, 'seed-proof-expiry') ON CONFLICT (id) DO NOTHING`,
      [seedUser.id],
    )
    await query(
      `/* seedProofExpiry:posts */
      INSERT INTO posts (id, created_by_id, post_type, title, markdown, created_via,
        gemini_embedding_2_content_sha256, llm_moderation_content_sha256)
      SELECT uuidv7(), $1::uuid, 'discussion', 'Expiry plan', 'Evidence', 'system',
        decode(repeat('00', 32), 'hex'), decode(repeat('00', 32), 'hex')
      FROM generate_series(1, $2)`,
      [seedUser.id, COUNT],
    )
    await query(
      `/* seedProofExpiry:cases */
      INSERT INTO moderation_cases (post_id)
      SELECT id FROM posts WHERE title = 'Expiry plan' AND created_by_id = $1`,
      [seedUser.id],
    )
    const { rows } = await query<{ id: string; deadline: string }>(
      `/* seedProofExpiry:reports */
      INSERT INTO moderation_reports
        (created_via, reporter_user_id, post_id, case_id, reason, original_reason, proof_deadline_at)
      SELECT 'system', $1, c.post_id, c.id, 'proof', 'proof',
        '1900-01-01'::timestamptz + row_number() OVER (ORDER BY c.post_id) * INTERVAL '1 second'
      FROM moderation_cases c JOIN posts p ON p.id = c.post_id
      WHERE p.title = 'Expiry plan' AND p.created_by_id = $1
      RETURNING id, proof_deadline_at::text AS deadline`,
      [seedUser.id],
    )
    await query(
      `/* seedProofExpiry:holds */
      INSERT INTO post_proof_legal_holds (post_id, placed_by_id, case_reference)
      SELECT post_id, $1::uuid, 'EXPLAIN case' FROM moderation_reports
      WHERE reporter_user_id = $1::uuid AND reason = 'proof'
        AND proof_deadline_at >= '1900-01-01'::timestamptz
        AND proof_deadline_at < '1900-01-03'::timestamptz
        AND proof_deadline_at < '1900-01-01'::timestamptz + INTERVAL '5001 seconds'`,
      [seedUser.id],
    )
    assert.equal(rows.length, COUNT)
    rows.sort((a, b) => a.deadline.localeCompare(b.deadline))
    await query(analyze)
    const evaluatedAt = '1900-01-03T00:00:00Z'
    for (const [suffix, offset] of [
      ['first', 0],
      ['deep', DEEP],
    ] as const) {
      const scenario = `post-proof-expiry-${suffix}`
      const cursor = offset
        ? { deadline: rows[offset - 1]!.deadline, id: rows[offset - 1]!.id }
        : undefined
      registerScenarioContract(scenario, {
        seededRows: { moderation_reports: COUNT, posts: COUNT, post_proof_legal_holds: COUNT / 2 },
        expectations: [
          { kind: 'queryBinds', token: 'LIMIT' },
          {
            kind: 'usesIndexes',
            indexes: ['idx_moderation_reports__proof_request_deadline'],
            maxRows: LIMIT,
          },
          { kind: 'maxProcessedRows', relation: 'moderation_reports', max: LIMIT },
          { kind: 'maxProcessedRows', relation: 'posts', max: LIMIT },
          { kind: 'maxProcessedRows', relation: 'post_proof_legal_holds', max: LIMIT },
          { kind: 'noSeqScan', relation: 'posts' },
          { kind: 'noSeqScan', relation: 'post_proof_legal_holds' },
          { kind: 'maxInputRows', nodeType: 'Sort', max: LIMIT },
        ],
      })
      await runAndCapture(
        scenario,
        async () => {
          const page = await readProofExpiryCandidates(
            { evaluatedAt, after: cursor, limit: LIMIT },
            query,
          )
          assert.ok(page.every(row => row.eligible === (offset === DEEP)))
          assert.deepEqual(
            page.map(row => row.id),
            rows.slice(offset, offset + LIMIT).map(row => row.id),
          )
        },
        suffix,
        operation,
        { transaction: query, exactCapturedNames: [operation] },
      )
    }
  } finally {
    await write(analyze)
  }
}
