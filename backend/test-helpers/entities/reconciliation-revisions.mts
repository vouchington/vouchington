import { randomInt } from 'node:crypto'
import { v7 } from 'uuid'
import { write } from '@data-stores/psql'

/** A synthetic clock inside the bootstrap child, away from wall-clock entity writes. */
export function createTestReconciliationClock(): number {
  const now = new Date()
  const nextMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 10)
  return nextMonth + randomInt(0, 7 * 24 * 60 * 60 * 1000)
}

/** Creates immutable revision clocks at insertion, including two revisions at the same instant. */
export async function insertTestReconciliationRevisionClocks(
  postId: string,
  actorId: string,
  msecs: number,
  revisionTypes: readonly ('create' | 'update')[] = ['update', 'update'],
) {
  const ids = revisionTypes.map((_, seq) => v7({ msecs, seq }))
  await write(
    `/* insertTestReconciliationRevisionClocks */
    INSERT INTO post_revisions (id, post_id, revision_type, revised_by_id, changes)
    SELECT id, $2::uuid, revision_type, $3::uuid, '{"markdown":{"before":"old","after":"new"}}'::jsonb
    FROM unnest($1::uuid[], $4::revision_types[]) fixture(id, revision_type) ORDER BY id`,
    [ids, postId, actorId, revisionTypes],
  )
  const { rows } = await write<{ id: string; epoch_us: string }>(
    `/* getTestReconciliationRevisionClocks */
    SELECT id, floor(extract(epoch FROM created_at) * 1000000)::text AS epoch_us
    FROM post_revisions WHERE id = ANY($1::uuid[]) ORDER BY created_at, id`,
    [ids],
  )
  return rows
}

/** Inserts precise mutable-row clocks without bypassing update triggers or immutable history. */
export async function insertTestReconciliationUrlClocks(
  hostnameId: string,
  actorId: string,
  msecs: number,
) {
  const ids = [v7({ msecs, seq: 0 }), v7({ msecs, seq: 1 }), v7({ msecs: msecs - 1 })]
  const base = new Date(msecs).toISOString().replace('Z', '')
  const timestamps = [`${base}000Z`, `${base}000Z`, `${base}001Z`]
  const { rows } = await write<{ id: string; epoch_us: string }>(
    `/* insertTestReconciliationUrlClocks */
    INSERT INTO urls (id, url, hostname_id, pathname, search_params, created_by_id, updated_at)
    SELECT id, 'https://precise.example.com/' || id::text, $3::uuid, '/' || id::text, '{}'::jsonb, $4::uuid, updated_at
    FROM unnest($1::uuid[], $2::timestamptz[]) fixture(id, updated_at) ORDER BY id
    RETURNING id, floor(extract(epoch FROM updated_at) * 1000000)::text AS epoch_us`,
    [ids, timestamps, hostnameId, actorId],
  )
  return rows.toSorted(
    (a, b) => Number(BigInt(a.epoch_us) - BigInt(b.epoch_us)) || a.id.localeCompare(b.id),
  )
}

/** Moves a URL's clock to now, as a write by a reconciliation side effect does. */
export async function touchTestReconciliationUrl(urlId: string): Promise<void> {
  await write(`/* touchTestReconciliationUrl */ UPDATE urls SET updated_at = NOW() WHERE id = $1`, [
    urlId,
  ])
}
