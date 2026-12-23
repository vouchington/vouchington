import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'

export type DispatchUrlCheckKind = 'hostname-healthy' | 'hostname-failing' | 'tier1' | 'tier2'

const DISPATCH_URL_MAX_BUFFERS: Readonly<Record<DispatchUrlCheckKind, number>> = {
  // Full seeded CI corpus adds +1 B-tree level (~1,000 buffers across 1,001 exclusivity probes)
  // vs an empty database (6,047 measured in CI for a 1,000-URL batch).
  'hostname-healthy': 7_000,
  'hostname-failing': 1_200,
  tier1: 4_500,
  tier2: 4_800,
}

/** Relocated original unit plan obligations, plus buffer and index bounds for crawl dispatchers. */
export function assertDispatchWorkPlan(
  kind: DispatchUrlCheckKind | 'crawl' | 'unfurl',
  result: ExplainResult,
): void {
  const nodes = collectPlanNodes(result.plan)
  const isUrlKind = kind !== 'crawl' && kind !== 'unfurl'
  const relation = isUrlKind ? 'urls' : 'user_referral_program_links'
  const scans = nodes.filter(node => node['Relation Name'] === relation)
  if (scans.length === 0 || scans.some(node => node['Node Type'] === 'Seq Scan'))
    throw new Error(`${result.name} must retain indexed ${relation} access`)
  const indexes = nodes.map(node => node['Index Name'])
  if (isUrlKind) {
    if (!indexes.some(index => typeof index === 'string' && index.includes('urls')))
      throw new Error('Missing URL index probe')
    const stateScans = nodes.filter(node => node['Relation Name'] === 'url_crawl_states')
    if (stateScans.length === 0 || stateScans.some(node => node['Node Type'] === 'Seq Scan'))
      throw new Error(`${result.name} must use indexed url_crawl_states access`)
    if (
      nodes.some(
        node =>
          typeof node['Relation Name'] === 'string' && node['Relation Name'].startsWith('crawls'),
      )
    )
      throw new Error(`${result.name} must not scan crawls history`)
    const root = nodes[0]
    const hits = root?.['Shared Hit Blocks']
    const reads = root?.['Shared Read Blocks']
    if (typeof hits !== 'number' || typeof reads !== 'number')
      throw new Error(`${result.name} must report shared buffers`)
    const maxBuffers = DISPATCH_URL_MAX_BUFFERS[kind]
    if (hits + reads > maxBuffers)
      throw new Error(
        `${result.name} accessed ${hits + reads} shared buffers; expected at most ${maxBuffers}`,
      )
  } else if (kind === 'crawl') {
    if (!indexes.includes('idx_user_referral_program_links__crawl_due'))
      throw new Error('Missing due-crawl index')
    if (scans.reduce((n, node) => n + Number(node['Actual Rows'] ?? 0), 0) > 2)
      throw new Error('Due page exceeds two candidates before retry filtering')
  } else {
    if (!indexes.includes('idx_user_referral_program_links__unfurl_requested'))
      throw new Error('Missing pending-timestamp index')
    if (scans.reduce((n, node) => n + Number(node['Rows Removed by Filter'] ?? 0), 0) > 1)
      throw new Error('Pending-unfurl scan filtered unrelated later work')
  }
}

/** The crawl page also joins each row's URL and hostname; unfurl may need one heap fetch per row. */
const DISPATCH_PAGE_MAX_BUFFERS = { crawl_due: 6_000, unfurl_requested: 1_200 } as const

/** A 1,000-row page plus its lookahead, read from the keyset index without rescanning the tie. */
export function assertReferralDispatchPagePlan(
  index: 'crawl_due' | 'unfurl_requested',
  result: ExplainResult,
): void {
  const nodes = collectPlanNodes(result.plan)
  const scans = nodes.filter(node => node['Relation Name'] === 'user_referral_program_links')
  if (scans.length === 0 || scans.some(node => node['Node Type'] === 'Seq Scan'))
    throw new Error(`${result.name} must retain indexed user_referral_program_links access`)
  if (!nodes.some(node => node['Index Name'] === `idx_user_referral_program_links__${index}`))
    throw new Error(`${result.name} must page through the ${index} index`)
  const read = scans.reduce(
    (n, node) => n + Number(node['Actual Rows']) + Number(node['Rows Removed by Filter'] ?? 0),
    0,
  )
  if (read > 1001) throw new Error(`${result.name} read ${read} rows for a 1,001-row page`)
  const buffers = Number(nodes[0]?.['Shared Hit Blocks']) + Number(nodes[0]?.['Shared Read Blocks'])
  if (!(buffers <= DISPATCH_PAGE_MAX_BUFFERS[index]))
    throw new Error(`${result.name} accessed ${buffers} shared buffers for one page`)
}
