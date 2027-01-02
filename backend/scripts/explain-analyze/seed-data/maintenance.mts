import { write } from '@data-stores/psql'
import { crawlUuidv7Prefix, SEED_PREFIX } from './common.mts'
import { printPlanDiagnostics } from './plan-diagnostics.mts'
import { buildSemanticIndexes } from './semantic-indexes.mts'

interface TableInfo {
  table: string
  column: string
  prefix?: string
  pattern?: string
}

export const SEEDED_ROW_COUNT_TARGETS: readonly TableInfo[] = [
  { table: 'users', column: 'id' },
  { table: 'follower_distributions', column: 'sender_user_id' },
  { table: 'follower_distribution_selected_recipients', column: 'recipient_user_id' },
  { table: 'follower_distribution_deliveries', column: 'recipient_user_id' },
  { table: 'user_email_addresses', column: 'user_id' },
  { table: 'oauth_clients', column: 'id' },
  { table: 'topics', column: 'id' },
  { table: 'individual_cards', column: 'id' },
  { table: 'individual_rewards_program_point_valuations', column: 'id' },
  { table: 'spending_entries', column: 'id' },
  { table: 'households', column: 'id' },
  { table: 'household_members', column: 'household_id' },
  { table: 'spending_category_topics', column: 'topic_id' },
  { table: 'individual_rewards_program_statuses', column: 'id' },
  { table: 'posts', column: 'id' },
  { table: 'stories', column: 'id' },
  { table: 'agent_moderations', column: 'id', pattern: '%' },
  { table: 'post_clearance_changes', column: 'post_id' },
  { table: 'post_feed_shares', column: 'recipient_user_id' },
  { table: 'post_admission_reservations', column: 'route', pattern: 'explain-admission' },
  { table: 'user_topic_import_attempts', column: 'intent_sha256', pattern: '000%' },
  { table: 'url_hostnames', column: 'id' },
  { table: 'urls', column: 'id' },
  { table: 'rss_feeds', column: 'id' },
  { table: 'rss_feed_item_guids', column: 'guid', pattern: 'seed-item-guid-%' },
  { table: 'rss_feed_item_sources', column: 'rss_feed_id' },
  { table: 'rss_feed_item_categories', column: 'topic_id' },
  { table: 'relation__user__vouch__url', column: 'subject_id' },
  { table: 'url_vouch_notes', column: 'user_id' },
  { table: 'relation__user__follow__user', column: 'subject_id' },
  { table: 'relation__user__mute__user', column: 'subject_id' },
  { table: 'relation__user__block__user', column: 'subject_id' },
  { table: 'remote_actors', column: 'id' },
  { table: 'relation__remote_actor__follow__user', column: 'subject_id' },
  { table: 'relation__post__category__topic', column: 'subject_id' },
  { table: 'relation__topic__parent__topic', column: 'subject_id' },
  { table: 'relation__user__follow__rss_feed', column: 'subject_id' },
  { table: 'relation__user__follow__topic', column: 'subject_id' },
  { table: 'notifications', column: 'user_id' },
  { table: 'conversations', column: 'id' },
  { table: 'conversation_messages', column: 'conversation_id' },
  { table: 'post_votes', column: 'user_id' },
  { table: 'topic_votes', column: 'user_id' },
  { table: 'crawls', column: 'id', prefix: crawlUuidv7Prefix },
  { table: 'crawl_chunks', column: 'crawl_id', prefix: crawlUuidv7Prefix },
  { table: 'post_slugs', column: 'post_id' },
  { table: 'topic_aliases', column: 'topic_id' },
  { table: 'user_profile_links', column: 'user_id' },
  { table: 'communities', column: 'id' },
  { table: 'community_members', column: 'community_id' },
  { table: 'community_post_reviews', column: 'community_id' },
  { table: 'community_list_topics', column: 'community_id' },
  { table: 'post_experience_topics', column: 'post_id' },
  { table: 'post_review_topic_ratings', column: 'post_id' },
  { table: 'hostname_votes', column: 'hostname_id' },
  { table: 'relation__post__related__url', column: 'object_id' },
  { table: 'referral_program_topics', column: 'topic_id' },
  { table: 'user_referral_program_links', column: 'referral_program_topic_id' },
  {
    table: 'facebook_accounts',
    column: 'facebook_user_id',
    pattern: 'explain-ingestion-facebook-%',
  },
  { table: 'x_accounts', column: 'x_user_id', pattern: 'explain-ingestion-x-%' },
  { table: 'github_accounts', column: 'github_user_id', pattern: 'explain-ingestion-github-%' },
  { table: 'gemini_embedding_batches', column: 'id' },
  { table: 'facebook_friends', column: 'facebook_friend_id', pattern: 'seed-fb-user-%' },
  { table: 'copyright_notices', column: 'id' },
]

export const ANALYZE_TARGETS = [
  ...new Set([
    ...SEEDED_ROW_COUNT_TARGETS.map(({ table }) => table),
    'conversation_participants',
    'post_moderation_versions',
    'post_moderation_dispositions',
    'community_agent_prompts',
    'agent_prompts',
    'agent_moderation_votes',
    'moderation_training_feedbacks',
    'moderator_actions',
    'moderation_transparency_released_daily_rollups',
    'rss_feed_items',
    'rss_feed_fetch_states',
    'api_keys',
    'user_roles',
    'user_lists',
    'user_list_posts',
    'relation__user__follow__list',
    'user_role_types',
    'blocklisted_domains',
    'gemini_embedding_2_embeddings',
    'domain_blocklist_sources',
    'user_agent_strings',
    'post_topic_alias_sources',
    'post_explicit_topic_categories',
    'post_images',
    'image_placements',
    'media_placements',
    'images',
    'media_delivery_registry_records',
    'media_delivery_registry_changes',
    'post_topic_recommendations',
    'relation__topic__category__topic',
    'relation__post__category__topic_alias',
    'relation__rss_feed_item__category__topic_alias',
    // mv_trending_communities counts these per community. Without statistics the planner
    // rescans their aggregates for every trending community and its refresh times out.
    'relation__user__proxy_follow__community',
    'relation__user__proxy_mute__community',
    'community_list_rss_feeds',
    'community_list_posts',
    // The followed feed joins the seeded 50 lists against thousands of list entries.
    'user_lists',
    'relation__user__follow__list',
    'user_list_posts',
    'community_list_url_hostnames',
    'community_list_urls',
    'retained_copyright_notice_identities',
  ]),
]

export function buildSeededRowCountQuery({ table, column, prefix, pattern }: TableInfo): {
  text: string
  values: readonly string[]
} {
  return {
    text: `/* printSeedRowCounts */ SELECT COUNT(*)::text AS count FROM "${table}" WHERE "${column}"::text LIKE $1`,
    values: [pattern ?? `${prefix ?? SEED_PREFIX}%`],
  }
}

export async function checkpointSeed(label: string): Promise<void> {
  const { rows } = await write<{ allowed: boolean }>(
    `/* seedExplainData */ SELECT pg_has_role(current_user, 'pg_checkpoint', 'USAGE') AS allowed`,
  )
  if (!rows[0]?.allowed) {
    console.warn('Skipping seed CHECKPOINT because the database role lacks pg_checkpoint.')
    return
  }
  console.log(`Checkpointing seed data after ${label}...`)
  await write('/* seedExplainData */ CHECKPOINT')
}

export async function printRowCounts(): Promise<void> {
  console.log('\nRow counts (seed data):')
  for (const target of SEEDED_ROW_COUNT_TARGETS) {
    const { text, values } = buildSeededRowCountQuery(target)
    const result = await write<{ count: string }>(text, values)
    const { table } = target
    console.log(`  ${table}: ${result.rows[0]?.count ?? '?'}`)
  }
}
export async function runAnalyze(): Promise<void> {
  console.log('\nRunning VACUUM (ANALYZE) on seeded tables...')
  // Each fixed target retains the ordinary statement budget and visibility maintenance.
  for (const table of ANALYZE_TARGETS) {
    await write(`/* seedExplainData */ VACUUM (ANALYZE) "${table}"`)
  }
  await printPlanDiagnostics(ANALYZE_TARGETS)
}

/** Seed-only: scenarios rerun runAnalyze, so the HNSW builds follow the initial heap cleanup. */
export async function runSeedAnalyze(): Promise<void> {
  await runAnalyze()
  await buildSemanticIndexes()
}
