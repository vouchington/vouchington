import { beginTransaction, readPool } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type ApprovedFediverseInstanceHostname = {
  hostname: string
}

/**
 * Lists the hostnames of every `fediverse_instance` topic an admin has approved for federation
 * (`fediverse_instance_topics.integration_status = 'approved'`). Used by the IPv6-only egress
 * diagnostic (backend/entrypoints/api/verify-ipv6-egress-vpc-evidence.mts) to audit that every
 * approved instance's actor host still resolves AAAA before `POST /ap/inbox` relies on IPv6-only
 * egress to fetch it directly.
 *
 * Excludes merged/soft-deleted topics per the canonical active-topic filter.
 *
 * Keep all pages on one snapshot so approvals changing during the audit cannot split the result.
 */
export async function listApprovedFediverseInstanceHostnames(
  pageSize = 500,
): Promise<ApprovedFediverseInstanceHostname[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500) {
    throw new RangeError('Expected a page size between 1 and 500')
  }
  await using transaction = await beginTransaction({ client: readPool })
  await transaction(sql`/* listApprovedFediverseInstanceHostnames:snapshot */
    SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`)

  type Instance = ApprovedFediverseInstanceHostname & { topic_id: string }
  const hosts: ApprovedFediverseInstanceHostname[] = []
  let after: Instance | undefined
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- Each page starts after the previous page's final topic.
    const { rows }: { rows: Instance[] } = await transaction<Instance>(sql`
      /* listApprovedFediverseInstanceHostnames */
      SELECT uh.hostname, tfi.topic_id
      FROM fediverse_instance_topics tfi
      JOIN topics t ON t.id = tfi.topic_id
      JOIN url_hostnames uh ON uh.id = t.hostname_id
      WHERE tfi.integration_status = 'approved'
        AND t.deleted_at IS NULL
        AND t.merged_into_topic_id IS NULL
        AND (${after?.hostname ?? null}::text IS NULL
          OR (uh.hostname, tfi.topic_id) > (${after?.hostname ?? null}::text, ${after?.topic_id ?? null}::uuid))
      ORDER BY uh.hostname, tfi.topic_id
      LIMIT ${pageSize}
    `)
    for (const { hostname } of rows) hosts.push({ hostname })
    if (rows.length < pageSize) break
    after = rows.at(-1)
  }
  await transaction.commit()
  return hosts
}
