import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import type { PoolClient } from '@data-stores/psql'
import { from as copyFrom } from 'pg-copy-streams'

export type MembershipDiffPaths = {
  membershipPath: string
  desiredPath: string
  addedPath: string
  removedPath: string
}

type DomainDiffTempTable =
  | 'tmp_domain_blacklist_added_domains'
  | 'tmp_domain_blacklist_removed_domains'

export async function stageBothDiffFiles(
  client: PoolClient,
  addedPath: string,
  removedPath: string,
): Promise<void> {
  await stageDiffFile(client, 'tmp_domain_blacklist_added_domains', addedPath)
  await stageDiffFile(client, 'tmp_domain_blacklist_removed_domains', removedPath)
}

async function stageDiffFile(
  client: PoolClient,
  table: DomainDiffTempTable,
  path: string,
): Promise<void> {
  await client.query(
    table === 'tmp_domain_blacklist_added_domains'
      ? '/* syncDomainsWithDatabase */ CREATE TEMP TABLE tmp_domain_blacklist_added_domains (domain TEXT NOT NULL)'
      : '/* syncDomainsWithDatabase */ CREATE TEMP TABLE tmp_domain_blacklist_removed_domains (domain TEXT NOT NULL)',
  )
  const copyStream = client.query(
    copyFrom(`/* syncDomainsWithDatabase */ COPY ${table} (domain) FROM STDIN`),
  )
  await pipeline(createReadStream(path), copyStream)
  await client.query(
    table === 'tmp_domain_blacklist_added_domains'
      ? '/* syncDomainsWithDatabase */ CREATE INDEX ON tmp_domain_blacklist_added_domains (domain)'
      : '/* syncDomainsWithDatabase */ CREATE INDEX ON tmp_domain_blacklist_removed_domains (domain)',
  )
}
