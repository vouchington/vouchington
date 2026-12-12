import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { beginTransaction, write } from '@data-stores/psql'
import { from as copyFrom } from 'pg-copy-streams'
import type { ImageBatchUpdateItem } from '@services/embeddings/batch/types'
import { csvEscape } from './csv.mts'

export async function applyImageBatchUpdates(items: ImageBatchUpdateItem[]): Promise<string[]> {
  if (items.length === 0) return []

  await using query = await beginTransaction()

  await query(
    `/* applyImageBatchUpdates */ CREATE TEMP TABLE temp_image_embedding_updates (
        entity_id TEXT NOT NULL,
        image_sha_256 BYTEA NOT NULL,
        embedding halfvec(1536) NOT NULL
      ) ON COMMIT DROP`,
  )

  const copyStream = query.client.query(
    copyFrom(
      `COPY temp_image_embedding_updates (entity_id, image_sha_256, embedding) FROM STDIN WITH (FORMAT CSV)`,
    ),
  )
  await pipeline(Readable.from(generateImageCsvRows(items)), copyStream)

  // Lock image rows in ascending id order before updating their vectors.
  const imageEntityIds = items.map(item => item.entity_id)
  await query(
    `/* applyImageBatchUpdates lockRows */
      SELECT id FROM images
      WHERE id = ANY($1::uuid[])
      ORDER BY id
      FOR UPDATE`,
    [imageEntityIds],
  )

  const { rows } = await write<{ id: string }>(
    `/* applyImageBatchUpdates */ UPDATE images
      SET gemini_embedding_2_embedding = u.embedding,
        gemini_embedding_2_embedding_created_at = NOW()
      FROM temp_image_embedding_updates u
      WHERE images.id = ANY($1::uuid[])
        AND images.id = u.entity_id::uuid
        AND images.sha_256 = u.image_sha_256
      RETURNING images.id`,
    [imageEntityIds],
    { query },
  )
  const updatedIds = rows.map((r: { id: string }) => r.id)

  await query.commit()

  return updatedIds
}

async function* generateImageCsvRows(items: ImageBatchUpdateItem[]): AsyncGenerator<string> {
  for (const item of items) {
    yield `${csvEscape(item.entity_id)},\\x${item.image_sha_256.toString('hex')},"[${item.embedding.join(',')}]"\n`
  }
}
