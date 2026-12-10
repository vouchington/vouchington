import { COMMENT_PARTITIONED_SCENARIO_IDS } from './comment-scenario-ids.mts'
import { CRITICAL_ALERT_SCENARIO_IDS } from './critical-alert-scenario-ids.mts'
import { HACKER_NEWS_SCALE_SCENARIO_IDS } from './hacker-news-scale-scenario-ids.mts'
import { COPYRIGHT_RECOVERY_SCENARIO_IDS } from './scenario-manifest-copyright-recovery.mts'
import { EMBEDDINGS_CAPACITY_SCENARIO_IDS } from './scenario-manifest-embeddings-capacity.mts'
import { FEEDS_SEARCH_SCENARIO_IDS } from './scenario-manifest-feeds-search.mts'
import { NOTIFICATIONS_MEMBERSHIPS_SCENARIO_IDS } from './scenario-manifest-notifications-memberships.mts'
import { POSTS_MODERATION_SCENARIO_IDS } from './scenario-manifest-posts-moderation.mts'
import { TOPICS_RETENTION_SCENARIO_IDS } from './scenario-manifest-topics-retention.mts'
import { assertScenarioManifest } from './scenario-manifest-check.mts'

// Each ordinary job restores the seed once and runs these domains in order.
export const ORDINARY_SHARD_DOMAINS = {
  'feeds-search': [
    'ingestion-crawl',
    'feeds-follows',
    'search-entities',
    'imports-retention',
    'after-communities',
  ],
  'posts-moderation': [
    'moderation',
    'read-paths',
    'story-engagement',
    'media-delivery',
    'after-accounts-rss',
  ],
  'copyright-recovery': ['copyright-cases', 'uploads-reports', 'recovery'],
  'topics-retention': [
    'publication-topics',
    'retention-recovery',
    'after-retention',
    'after-notifications',
  ],
  'notifications-memberships': [
    'round-trips',
    'rss-notifications',
    'after-memberships',
    'after-topics',
  ],
  'embeddings-capacity': ['embeddings-payments', 'capacity-audit'],
} as const
export type OrdinaryExplainShard = keyof typeof ORDINARY_SHARD_DOMAINS
export type ExplainDomain = (typeof ORDINARY_SHARD_DOMAINS)[OrdinaryExplainShard][number]
export const ORDINARY_EXPLAIN_SHARDS = Object.keys(ORDINARY_SHARD_DOMAINS) as OrdinaryExplainShard[]
export const EXPLAIN_SHARDS = [...ORDINARY_EXPLAIN_SHARDS, 'partition', 'hn-scale'] as const
export const SHARD_ARTIFACT_PREFIX = 'explain-analyze-results-'
export type ExplainShard = (typeof EXPLAIN_SHARDS)[number]
export type FixedExplainShard = Exclude<ExplainShard, OrdinaryExplainShard>

// The partitioned comment fixture is additive: its monthly bounds start after the current UTC
// month, so no other scenario reads it. runCommentDescendantPartitionedPages seeds and captures
// exactly these scenarios (the critical-alert recipient pages run at its end), which makes them
// the only ones the partition shard runs.
export const PARTITION_SHARD_SCENARIO_IDS: readonly string[] = [
  ...COMMENT_PARTITIONED_SCENARIO_IDS,
  ...CRITICAL_ALERT_SCENARIO_IDS,
]

// The million-post Hacker News fixture seeds its own future partitions. Only its scenarios read
// them, and its load runs in parallel with the ordinary domains.
export const HN_SCALE_SHARD_SCENARIO_IDS: readonly string[] = HACKER_NEWS_SCALE_SCENARIO_IDS

export const FIXED_SHARD_SCENARIO_IDS: Readonly<Record<FixedExplainShard, readonly string[]>> = {
  partition: PARTITION_SHARD_SCENARIO_IDS,
  'hn-scale': HN_SCALE_SHARD_SCENARIO_IDS,
}

export const SHARD_SCENARIO_IDS: Readonly<Record<ExplainShard, readonly string[]>> = {
  'feeds-search': FEEDS_SEARCH_SCENARIO_IDS,
  'posts-moderation': POSTS_MODERATION_SCENARIO_IDS,
  'copyright-recovery': COPYRIGHT_RECOVERY_SCENARIO_IDS,
  'topics-retention': TOPICS_RETENTION_SCENARIO_IDS,
  'notifications-memberships': NOTIFICATIONS_MEMBERSHIPS_SCENARIO_IDS,
  'embeddings-capacity': EMBEDDINGS_CAPACITY_SCENARIO_IDS,
  ...FIXED_SHARD_SCENARIO_IDS,
}

/** An unset shard runs everything, as local runs do. */
export function parseExplainShard(value: string | undefined): ExplainShard | undefined {
  if (value === undefined || value === '') return undefined
  const shard = EXPLAIN_SHARDS.find(candidate => candidate === value)
  if (shard === undefined)
    throw new Error(`Invalid EXPLAIN_SHARD:"${value}"; expected ${EXPLAIN_SHARDS.join('|')}`)
  return shard
}

export function isOrdinaryExplainShard(
  shard: ExplainShard | undefined,
): shard is OrdinaryExplainShard {
  return ORDINARY_EXPLAIN_SHARDS.some(ordinary => ordinary === shard)
}

/** Checks that the fixture shard scenario sets are unique, disjoint, and belong to the manifest. */
export function assertFixedShardDeclarations(
  manifest: readonly string[],
  fixedShards: Readonly<Record<FixedExplainShard, readonly string[]>> = FIXED_SHARD_SCENARIO_IDS,
): void {
  const manifestSet = new Set(manifest)
  const seen = new Map<string, FixedExplainShard[]>()
  for (const [shard, ids] of Object.entries(fixedShards) as [
    FixedExplainShard,
    readonly string[],
  ][]) {
    const missing = ids.filter(id => !manifestSet.has(id))
    if (ids.length === 0 || missing.length > 0 || new Set(ids).size !== ids.length)
      throw new Error(
        `EXPLAIN ${shard} shard declares unknown, empty, or duplicate ids [${missing.join(', ')}]`,
      )
    for (const id of ids) seen.set(id, [...(seen.get(id) ?? []), shard])
  }
  const both = [...seen].filter(([, shards]) => shards.length > 1).map(([id]) => id)
  if (both.length > 0)
    throw new Error(`EXPLAIN fixture shards overlap on scenarios [${both.join(', ')}]`)
}

/** Checks that a single ordinary shard or standalone domain completed only ordinary manifest ids. */
export function assertOrdinaryCompletedScenarios(
  completed: readonly string[],
  manifest: readonly string[],
  owner: string,
  fixedShards: Readonly<Record<FixedExplainShard, readonly string[]>> = FIXED_SHARD_SCENARIO_IDS,
): void {
  if (completed.length === 0) throw new Error(`EXPLAIN ${owner} completed no scenarios`)
  const fixedIds = new Set(Object.values(fixedShards).flat())
  const ordinaryManifest = new Set(manifest.filter(id => !fixedIds.has(id)))
  const unexpected = completed.filter(id => !ordinaryManifest.has(id))
  const duplicates = completed.filter((id, index) => completed.indexOf(id) !== index)
  if (unexpected.length > 0 || duplicates.length > 0)
    throw new Error(
      `EXPLAIN ${owner} scenario mismatch; unexpected=[${unexpected.join(', ')}] duplicates=[${[...new Set(duplicates)].join(', ')}]`,
    )
}

/** Validate exactly the scheduled shard, or the whole manifest for an unsharded run. */
export function assertShardCompletedScenarios(
  completed: readonly string[],
  shard: ExplainShard | undefined,
  manifest: readonly string[],
): void {
  assertScenarioManifest(completed, shard === undefined ? manifest : SHARD_SCENARIO_IDS[shard])
}

/** Missing planner output means full validation. An empty plan never starts a shard job. */
export function readSelectedExplainShards(): readonly ExplainShard[] {
  const output = process.env.EXPLAIN_SELECTED_SHARDS
  if (!output) return EXPLAIN_SHARDS
  const names: unknown = JSON.parse(output)
  if (!Array.isArray(names) || names.length === 0)
    throw new Error('Expected a nonempty EXPLAIN shard list')
  const selected = EXPLAIN_SHARDS.filter(shard => names.includes(shard))
  if (selected.length !== names.length)
    throw new Error('EXPLAIN shard list contains unknown or duplicate shards')
  return selected
}

if (import.meta.main) {
  const shards = readSelectedExplainShards()
  console.log(`shards=${JSON.stringify(shards)}`)
  console.log(`artifact-names=${shards.map(name => `${SHARD_ARTIFACT_PREFIX}${name}`).join(' ')}`)
}
