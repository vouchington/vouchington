import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { beginTransaction } from '@data-stores/psql'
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

  // The batch ID array keeps a single images_pkey scan at the 1,000-row
  // ingestion limit. A plain join probed the index once per staged row.
  const { rows } = await query<{ id: string }>(
    `/* applyImageBatchUpdates */
      -- no-mistakes-bound postgres-bounded-statements rows<=1000: ingestResultFiles writes at most 1000 rows per COPY file. Each staged ID can match only one images primary key.
      UPDATE images
      SET gemini_embedding_2_embedding = u.embedding,
        gemini_embedding_2_embedding_created_at = NOW()
      FROM temp_image_embedding_updates u
      WHERE images.id = ANY(ARRAY(SELECT entity_id::uuid FROM temp_image_embedding_updates))
        AND images.id = u.entity_id::uuid
        AND images.sha_256 = u.image_sha_256
      RETURNING images.id`,
  )

  await query.commit()

  return rows.map(row => row.id)
}
