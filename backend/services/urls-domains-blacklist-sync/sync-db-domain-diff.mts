import { getUrlsDomainsBlacklistWorkLimit } from '@services/urls-domains-blacklist/work-limits'
import type { TransactionQuery } from '@data-stores/psql'
import type { DomainBlacklistSourceId } from '@services/urls-domains-blacklist/sources'

export async function persistDomainDiff(
  query: TransactionQuery,
  sourceId: DomainBlacklistSourceId,
  sourceType: 'url' | 'email',
): Promise<{ domainsAdded: number }> {
  await query(
    `/* syncDomainsWithDatabase */
      INSERT INTO url_hostnames (hostname, publicly_introduced_at)
      SELECT domain, CASE WHEN $1::text = 'url' THEN CURRENT_TIMESTAMP ELSE NULL END
      FROM tmp_domain_blacklist_added_domains
      ORDER BY domain
      ON CONFLICT (hostname) DO UPDATE SET
        publicly_introduced_at = COALESCE(url_hostnames.publicly_introduced_at, EXCLUDED.publicly_introduced_at)
      WHERE EXCLUDED.publicly_introduced_at IS NOT NULL
        AND url_hostnames.publicly_introduced_at IS NULL
    `,
    [sourceType],
  )
  await persistInheritedParentBlocks(query)
  const { rows } = await query<{ count: string }>(
    `/* syncDomainsWithDatabase */
        WITH inserted AS (
          INSERT INTO blocklisted_domains (source_id, domain, url_hostname_id)
          SELECT $1::bigint AS source_id, added.domain, hostname.id
          FROM tmp_domain_blacklist_added_domains added
          JOIN url_hostnames hostname ON hostname.hostname = added.domain
          ORDER BY added.domain ASC NULLS LAST, source_id ASC NULLS LAST
          ON CONFLICT (domain, source_id) DO NOTHING
          RETURNING domain
        )
        SELECT COUNT(*)::text AS count FROM inserted
      `,
    [sourceId],
  )
  await removeStagedMemberships(query, sourceId)
  return { domainsAdded: Number(rows[0]?.count ?? 0) }
}

async function persistInheritedParentBlocks(query: TransactionQuery): Promise<void> {
  // Like upsertUrlHostnames, only an independent active parent block is inherited.
  // A concurrent staff block and a new feed child can miss each other. Check again
  // before removing feed coverage, while the child is visible to staff cleanup.
  await query(`/* syncDomainsWithDatabase:inheritedParentBlocks */
    WITH RECURSIVE changed_domains AS (
      SELECT domain, false AS removing FROM tmp_domain_blacklist_added_domains
      UNION ALL
      SELECT domain, true AS removing FROM tmp_domain_blacklist_removed_domains
    ), parent_candidates(child_hostname, parent_hostname, removing) AS (
      SELECT domain, domain, removing FROM changed_domains
      UNION ALL
      SELECT child_hostname, substring(parent_hostname FROM position('.' IN parent_hostname) + 1), removing
      FROM parent_candidates
      WHERE position('.' IN parent_hostname) > 0
    ), inherited_children AS (
      SELECT DISTINCT child.id
      FROM parent_candidates candidate
      JOIN url_hostnames child ON child.hostname = candidate.child_hostname
      JOIN url_hostnames parent ON parent.hostname = candidate.parent_hostname
      JOIN url_hostname_blocks parent_block ON parent_block.url_hostname_id = parent.id
        AND parent_block.lifted_at IS NULL
        AND parent_block.blocked_source NOT IN ('url_blocklist', 'email_blocklist')
      WHERE NOT EXISTS (
        SELECT 1 FROM url_hostname_blocks child_block
        WHERE child_block.url_hostname_id = child.id
          AND child_block.domain_blocklist_source_id IS NULL
          AND (child_block.lifted_at IS NULL
            OR (candidate.removing AND child_block.lifted_by_id IS NOT NULL
              AND child_block.lifted_at >= parent_block.created_at))
      )
    )
    INSERT INTO url_hostname_blocks (url_hostname_id, blocked_source)
    SELECT id, 'parent_hostname' FROM inherited_children ORDER BY id
  `)
}

// The block-lift trigger locks hostnames by UUID within each DELETE. Stage the
// targets once so overlapping sources take those locks in the same order across
// pages too. The original domain diff stays available for cache invalidation.
async function removeStagedMemberships(
  query: TransactionQuery,
  sourceId: DomainBlacklistSourceId,
): Promise<void> {
  const { rowCount } = await query(
    `/* syncDomainsWithDatabase:stageRemovalTargets */
      CREATE TEMP TABLE tmp_domain_blacklist_removal_targets ON COMMIT DROP AS
      SELECT membership.id, membership.url_hostname_id
      FROM tmp_domain_blacklist_removed_domains staged
      JOIN blocklisted_domains membership ON membership.domain = staged.domain
      WHERE membership.source_id = $1`,
    [sourceId],
  )
  if (!rowCount) return
  await query(`/* syncDomainsWithDatabase:indexRemovalTargets */
    CREATE UNIQUE INDEX ON tmp_domain_blacklist_removal_targets (url_hostname_id)`)
  const batchSize = getUrlsDomainsBlacklistWorkLimit('removal_batch_size')
  const pageCount = Math.ceil(rowCount / batchSize)
  let after = '00000000-0000-0000-0000-000000000000'
  for (let page = 0; page < pageCount; page++) {
    // oxlint-disable-next-line no-await-in-loop -- each page starts after the preceding page's last hostname.
    const result = await removeMembershipPage(query, after, batchSize)
    after = result.url_hostname_id
  }
}

async function removeMembershipPage(
  query: TransactionQuery,
  after: string,
  batchSize: number,
): Promise<{ url_hostname_id: string }> {
  const { rows } = await query<{ url_hostname_id: string }>(
    `/* syncDomainsWithDatabase:removeMemberships */
      WITH page AS (
        SELECT id, url_hostname_id FROM tmp_domain_blacklist_removal_targets
        WHERE url_hostname_id > $1
        ORDER BY url_hostname_id
        LIMIT $2
      ), removed AS (
        DELETE FROM blocklisted_domains target USING page WHERE target.id = page.id
      )
      SELECT url_hostname_id FROM page ORDER BY url_hostname_id DESC LIMIT 1`,
    [after, batchSize],
  )
  return rows[0]!
}
