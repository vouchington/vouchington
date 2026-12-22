import { write } from '@data-stores/psql'
import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import type { ViewUrl } from './types.mts'

export type UpsertedUrlRow = ViewUrl & {
  hostname_id: string
  inserted: boolean
  media_type_changed: boolean
  canonical_hostname_id: string | null
}

const hydratedUrlSelect = `
  SELECT
    'url' AS __entity_type,
    upserted.inserted,
    upserted.media_type_changed,
    upserted.hostname_id,
    upserted.id,
    upserted.url,
    upserted.pathname,
    upserted.search_params,
    upserted.canonical_url_id,
    CASE
      WHEN upserted.canonical_url_id IS NULL OR upserted.canonical_url_id = upserted.id
        THEN upserted.hostname_id
      ELSE NULL
    END AS canonical_hostname_id,
    (TO_JSONB(view_url_hostnames) - 'publicly_introduced_at')::json AS hostname
  FROM upserted
  JOIN view_url_hostnames ON view_url_hostnames.id = upserted.hostname_id
`

export async function upsertUrlRows(
  values: [string[], ...unknown[]],
  contentTypeIds: string[] | null,
  queryOptions: QueryOptions & { query: TransactionQuery },
): Promise<UpsertedUrlRow[]> {
  // Link edits rely on ON CONFLICT DO UPDATE locking even unchanged aliases and
  // destinations until commit. The WHERE guard skips the rewrite and RETURNING.
  const written = await writeUrlRows(values, contentTypeIds, queryOptions)
  if (written.length === values[0].length)
    return attachDistinctCanonicalHostnames(written, queryOptions)

  const byUrl = new Map(written.map(row => [row.url, row]))
  const missing = values[0].filter(url => !byUrl.has(url))
  // A competing insert may have committed after the write took its snapshot.
  const { rows } = await write<UpsertedUrlRow>(
    `/* addUrls.unchanged */
      WITH upserted AS (
        SELECT id, url, hostname_id, pathname, search_params, canonical_url_id,
          false AS inserted, false AS media_type_changed
        FROM urls WHERE url = ANY($1::text[])
      )
      ${hydratedUrlSelect}
    `,
    [missing],
    queryOptions,
  )
  for (const row of rows) byUrl.set(row.url, row)
  return attachDistinctCanonicalHostnames(
    values[0].map(url => {
      const row = byUrl.get(url)
      if (!row) throw new Error('Missing URL after upsert')
      return row
    }),
    queryOptions,
  )
}

async function writeUrlRows(
  values: unknown[],
  contentTypeIds: string[] | null,
  queryOptions: QueryOptions,
): Promise<UpsertedUrlRow[]> {
  if (contentTypeIds === null) {
    const { rows } = await write<UpsertedUrlRow>(
      `/* addUrls */
        WITH upserted AS (
          INSERT INTO urls (url, hostname_id, pathname, search_params, created_by_id)
          SELECT
            input.url,
            input.hostname_id,
            input.pathname,
            input.search_params,
            input.created_by_id
          FROM unnest(
            $1::text[], $2::uuid[], $3::text[], $4::jsonb[], $5::uuid[]
          ) AS input(url, hostname_id, pathname, search_params, created_by_id)
          ORDER BY input.url
          ON CONFLICT (url)
          DO UPDATE
          SET hostname_id = EXCLUDED.hostname_id
          WHERE urls.hostname_id IS DISTINCT FROM EXCLUDED.hostname_id
          RETURNING id, url, hostname_id, pathname, search_params, canonical_url_id, old.id IS NULL AS inserted,
            false AS media_type_changed
        )
        ${hydratedUrlSelect}
      `,
      values,
      queryOptions,
    )
    return rows
  }

  const { rows } = await write<UpsertedUrlRow>(
    `/* addUrls:withContentType */
      WITH upserted AS (
        INSERT INTO urls (
          url,
          hostname_id,
          pathname,
          search_params,
          created_by_id,
          media_type_id
        )
        SELECT
          input.url,
          input.hostname_id,
          input.pathname,
          input.search_params,
          input.created_by_id,
          input.media_type_id
        FROM unnest(
          $1::text[], $2::uuid[], $3::text[], $4::jsonb[], $5::uuid[], $6::bigint[]
        ) AS input(
          url,
          hostname_id,
          pathname,
          search_params,
          created_by_id,
          media_type_id
        )
        ORDER BY input.url
        ON CONFLICT (url)
        DO UPDATE
        SET
          hostname_id = EXCLUDED.hostname_id,
          media_type_id = EXCLUDED.media_type_id
        WHERE urls.hostname_id IS DISTINCT FROM EXCLUDED.hostname_id
           OR urls.media_type_id IS DISTINCT FROM EXCLUDED.media_type_id
        RETURNING id, url, hostname_id, pathname, search_params, canonical_url_id, old.id IS NULL AS inserted,
          old.id IS NOT NULL AND old.media_type_id IS DISTINCT FROM new.media_type_id AS media_type_changed
      )
      ${hydratedUrlSelect}
    `,
    [...values, contentTypeIds],
    queryOptions,
  )
  return rows
}

/**
 * Resolve distinct targets after combining written and unchanged rows. A target committed
 * during the conflict wait can be absent from the write snapshot even for a returned row.
 */
export async function attachDistinctCanonicalHostnames(
  rows: UpsertedUrlRow[],
  options: QueryOptions,
): Promise<UpsertedUrlRow[]> {
  const canonicalIds = [
    ...new Set(
      rows.flatMap(row =>
        row.canonical_url_id && row.canonical_url_id !== row.id ? [row.canonical_url_id] : [],
      ),
    ),
  ]
  if (canonicalIds.length === 0) return rows
  const { rows: canonicals } = await write<{ id: string; hostname_id: string }>(
    `/* addUrls.canonicalHostnames */
      SELECT id, hostname_id
      FROM urls
      WHERE id = ANY($1::uuid[])
    `,
    [canonicalIds],
    options,
  )
  const hostnameById = new Map(canonicals.map(row => [row.id, row.hostname_id]))
  return rows.map(row => {
    if (!row.canonical_url_id || row.canonical_url_id === row.id) return row
    const hostnameId = hostnameById.get(row.canonical_url_id)
    return hostnameId ? { ...row, canonical_hostname_id: hostnameId } : row
  })
}
