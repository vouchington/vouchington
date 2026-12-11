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

export async function stageBothDiffFiles(
  client: PoolClient,
  addedPath: string,
  removedPath: string,
): Promise<void> {
  await stageDiffFile(client, 'added', addedPath)
  await stageDiffFile(client, 'removed', removedPath)
}

async function stageDiffFile(
  client: PoolClient,
  kind: 'added' | 'removed',
  path: string,
): Promise<void> {
  await client.query(
    kind === 'added'
      ? '/* syncDomainsWithDatabase */ CREATE TEMP TABLE tmp_domain_blacklist_added_domains (domain TEXT NOT NULL)'
      : '/* syncDomainsWithDatabase */ CREATE TEMP TABLE tmp_domain_blacklist_removed_domains (domain TEXT NOT NULL)',
  )
  const copyStream = client.query(
    copyFrom(
      kind === 'added'
        ? '/* syncDomainsWithDatabase */ COPY tmp_domain_blacklist_added_domains (domain) FROM STDIN'
        : '/* syncDomainsWithDatabase */ COPY tmp_domain_blacklist_removed_domains (domain) FROM STDIN',
    ),
  )
  await pipeline(createReadStream(path), copyStream)
  await client.query(
    kind === 'added'
      ? '/* syncDomainsWithDatabase */ CREATE INDEX ON tmp_domain_blacklist_added_domains (domain)'
      : '/* syncDomainsWithDatabase */ CREATE INDEX ON tmp_domain_blacklist_removed_domains (domain)',
  )
}
