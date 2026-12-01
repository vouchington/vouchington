import { setTimeout as delay } from 'node:timers/promises'
import { write } from '@data-stores/psql'

const MAX_ATTEMPTS = 20
const RETRY_DELAY_MS = 500

interface PartiallyVisibleRelation {
  relation: string
  pages: number
  allVisible: number
}

async function findPartiallyVisibleRelations(
  relations: readonly string[],
): Promise<PartiallyVisibleRelation[]> {
  const { rows } = await write<{ relation: string; pages: number; all_visible: number }>(
    `/* readExplainFixtureVisibilityMap */
      SELECT c.relname AS relation, c.relpages AS pages, c.relallvisible AS all_visible
      FROM pg_class c
      WHERE c.oid = ANY(SELECT to_regclass(name)::oid FROM unnest($1::text[]) AS input(name))
        AND c.relallvisible < c.relpages`,
    [relations],
  )
  return rows.map(row => ({
    relation: row.relation,
    pages: row.pages,
    allVisible: row.all_visible,
  }))
}

async function describeHorizonHolders(): Promise<string> {
  const { rows } = await write<{ description: string }>(
    `/* readExplainFixtureHorizonHolders */
      SELECT format('pid %s %s %s xid=%s xmin=%s since %s: %s', pid, backend_type, state,
        backend_xid, backend_xmin, COALESCE(xact_start, backend_start), left(query, 120)) AS description
      FROM pg_stat_activity
      WHERE pid <> pg_backend_pid() AND (backend_xid IS NOT NULL OR backend_xmin IS NOT NULL)
      ORDER BY age(COALESCE(backend_xid, backend_xmin)) DESC NULLS LAST
      LIMIT 10`,
  )
  return rows.length > 0
    ? rows.map(row => row.description).join('\n')
    : 'no other backend holds an xmin'
}

/**
 * VACUUM (ANALYZE) the fixture relations and require every heap page to be marked all-visible.
 * Plans for these fixtures are index-only scans, whose cost depends on the visibility map. VACUUM
 * only marks a page all-visible when no other backend (for example a concurrent autovacuum
 * ANALYZE of a seeded table) holds an xmin older than the fixture rows, so a run that overlaps such
 * a backend loses the index-only scans and then fails a plan gate for an unrelated reason. Retry
 * until the holder finishes; if it never does, fail here and name the holders.
 */
export async function vacuumFixtureAllVisible(
  label: string,
  relations: readonly string[],
): Promise<void> {
  const names = relations.map(name => `"${name.replaceAll('"', '""')}"`).join(', ')
  let remaining: PartiallyVisibleRelation[] = []
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    // DISABLE_PAGE_SKIPPING waits for a page's cleanup lock instead of skipping a pinned page.
    // INDEX_CLEANUP ON stops VACUUM skipping the index pass when under about 2% of pages hold dead
    // items; without the pass those pages keep LP_DEAD items and never become all-visible.
    await write(
      `/* vacuumAnalyzeExplainFixture:${label} */ VACUUM (ANALYZE, DISABLE_PAGE_SKIPPING, INDEX_CLEANUP ON) ${names}`,
    )
    remaining = await findPartiallyVisibleRelations(relations)
    if (remaining.length === 0) return
    await delay(RETRY_DELAY_MS)
  }
  throw new Error(
    `${label} fixture pages stayed not all-visible after ${MAX_ATTEMPTS} VACUUM attempts: ${JSON.stringify(remaining)}\n${await describeHorizonHolders()}`,
  )
}
