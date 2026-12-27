import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { readPool, type PoolClient } from '@data-stores/psql'
import type { DomainBlacklistSourceId } from '@services/urls-domains-blacklist/sources'
import { to as copyTo } from 'pg-copy-streams'
import { sourceMembershipOrderSql } from './membership-copy-sql.mts'
import { parseSourceId } from './sync-utils.mts'

/** Stream one source's membership, already ordered for `comm`. */
export async function copySourceMembership(
  sourceId: DomainBlacklistSourceId,
  destination: string,
  pool: typeof readPool = readPool,
): Promise<void> {
  const id = parseSourceId(sourceId)
  const client = await pool.connect()
  try {
    await copyMembershipFromClient(client, id, destination)
  } finally {
    client.release()
  }
}

async function copyMembershipFromClient(
  client: PoolClient,
  sourceIdLiteral: string,
  destination: string,
): Promise<void> {
  const copy = client.query(
    copyTo(
      `/* copySourceMembership */
      COPY (
        ${sourceMembershipOrderSql(sourceIdLiteral)}
      ) TO STDOUT`,
    ),
  )
  await pipeline(copy, createWriteStream(destination))
}
