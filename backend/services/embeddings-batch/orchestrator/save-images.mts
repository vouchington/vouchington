import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { beginTransaction, write } from '@data-stores/psql'
import { from as copyFrom } from 'pg-copy-streams'

export async function applyImageBatchUpdates(filePath: string): Promise<string[]> {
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
      `COPY temp_image_embedding_updates (entity_id, image_sha_256, embedding) FROM STDIN WITH (FORMAT BINARY)`,
    ),
  )
  await pipeline(createReadStream(filePath), copyStream)

  const { rows: staged } = await query<{ entity_id: string }>(
    `/* applyImageBatchUpdates metadata */ SELECT entity_id FROM temp_image_embedding_updates`,
  )
  const imageIds = staged.map(row => row.entity_id)
  // Lock image rows in ascending id order before updating their vectors.
  await query(
    `/* applyImageBatchUpdates lockRows */
      SELECT id FROM images
      WHERE id = ANY($1::uuid[])
      ORDER BY id
      FOR UPDATE`,
    [imageIds],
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
    [imageIds],
    { query },
  )
  const updatedIds = rows.map((r: { id: string }) => r.id)

  await query.commit()

  return updatedIds
}
