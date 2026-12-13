import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { contentHash, seedUuid } from './common.mts'
import { PostSeedDiagnostics, type SeedBackend } from './post-diagnostics.mts'

export async function seedPosts(
  count = 10_000,
  startIndex = 0,
  postTypeForIndex: (
    index: number,
  ) => 'discussion' | 'review' | 'experience' | 'topic_recommendation' = index =>
    index % 3 === 0 ? 'discussion' : index % 3 === 1 ? 'review' : 'experience',
  idForIndex: (index: number) => string = index => seedUuid(index, '05'),
  fixture?: TransactionQuery,
): Promise<void> {
  console.log(`Seeding ${count} posts...`)
  const diagnostics = new PostSeedDiagnostics()
  try {
    await using owned = fixture
      ? undefined
      : await diagnostics.operation('begin', null, () => beginTransaction())
    const transaction = fixture ?? owned!
    const { rows: backendRows } = await diagnostics.operation('backend_context', null, () =>
      transaction<SeedBackend>(
        `/* explainSeedBackendPid */ SELECT pg_backend_pid() AS pid,
              current_setting('jit') AS jit,
              current_setting('work_mem') AS work_mem,
              current_setting('plan_cache_mode') AS plan_cache_mode,
              current_setting('server_version') AS server_version`,
      ),
    )
    diagnostics.startObserver(backendRows[0])
    for (let i = 0; i < count; i += 500) {
      const batchIndex = i / 500
      await diagnostics.operation('batch', batchIndex, async () => {
        const batch = Math.min(500, count - i)
        const postIds: string[] = []
        const postTypes: string[] = []
        const titles: string[] = []
        const markdowns: string[] = []
        const userIds: string[] = []
        const hashes: Buffer[] = []
        const results: (string | null)[] = []
        const scoreRanges: (string | null)[] = []
        for (let j = 0; j < batch; j++) {
          const idx = startIndex + i + j
          const id = idForIndex(idx)
          const userId = seedUuid(idx % 20_000, '01')
          const postType = postTypeForIndex(idx)
          const title = `Seed Post ${idx}`
          const markdown = `Content for seed post ${idx}`
          const hash = contentHash(`post-${idx}`)
          const isExperience = postType === 'experience'
          const result = isExperience ? (idx % 2 === 0 ? 'approved' : 'denied') : null
          const scoreRange = isExperience
            ? ['300-579', '580-669', '670-739', '740-799', '800-850'][idx % 5]
            : null
          postIds.push(id)
          postTypes.push(postType)
          titles.push(title)
          markdowns.push(markdown)
          userIds.push(userId)
          hashes.push(hash)
          results.push(result)
          scoreRanges.push(scoreRange)
        }
        await diagnostics.operation('insert', batchIndex, () =>
          transaction(
            `/* seedExplainData */
        WITH seed AS (
          SELECT * FROM UNNEST($1::uuid[], $2::post_types[], $3::text[], $4::text[],
            $5::uuid[], $6::bytea[], $7::experience_outcomes[], $8::text[])
            WITH ORDINALITY AS input (id, post_type, title, markdown, author_id, hash, outcome, score_range, ordinal)
        ), inserted_posts AS (
          INSERT INTO posts (
            created_via, id, post_type, title, markdown, created_by_id,
            gemini_embedding_2_content_sha256, llm_moderation_content_sha256
          )
          SELECT 'system', id, post_type, title, markdown, author_id, hash, hash
          FROM seed ORDER BY ordinal ON CONFLICT DO NOTHING RETURNING id
        ), inserted_experiences AS (
          INSERT INTO experiences (post_id, template_key, outcome)
          SELECT seed.id, 'credit_card', seed.outcome FROM seed
          JOIN inserted_posts ON inserted_posts.id = seed.id
          WHERE seed.post_type = 'experience'
          RETURNING post_id
        )
        INSERT INTO financial_experiences (post_id, credit_score_range)
        SELECT seed.id, seed.score_range::experience_credit_score_ranges FROM seed
        JOIN inserted_experiences ON inserted_experiences.post_id = seed.id`,
            [postIds, postTypes, titles, markdowns, userIds, hashes, results, scoreRanges],
          ),
        )
        await diagnostics.operation('clearance', batchIndex, () =>
          transaction(
            `/* seedExplainData */
             WITH seed_posts AS (SELECT UNNEST($1::uuid[]) AS post_id),
             inserted_change AS (
               INSERT INTO post_clearance_changes (post_id, change_type, metadata)
               SELECT seed_posts.post_id, 'approve', '{"source":"explain-seed"}'::jsonb
               FROM seed_posts JOIN posts ON posts.id = seed_posts.post_id
               WHERE posts.approved_at IS NULL AND posts.rejected_at IS NULL AND posts.in_review_at IS NULL
               RETURNING post_id, created_at, changed_by_id, public_reason_code, is_platform_override
             )
             UPDATE posts SET clearance_version = posts.clearance_version + 1,
               clearance_changed_at = inserted_change.created_at,
               clearance_changed_by_id = inserted_change.changed_by_id,
               clearance_public_reason_code = inserted_change.public_reason_code,
               clearance_is_platform_override = inserted_change.is_platform_override,
               approved_at = inserted_change.created_at, rejected_at = NULL, in_review_at = NULL
             FROM inserted_change WHERE posts.id = inserted_change.post_id`,
            [postIds],
          ),
        )
      })
      if (batchIndex === 0) {
        await diagnostics.operation('analyze_post_stats', batchIndex, () =>
          transaction('/* explainSeedPostStats */ ANALYZE retained_post_identities, posts'),
        )
      }
    }

    if (owned) await diagnostics.operation('commit', null, () => owned.commit())
  } finally {
    await diagnostics.stop()
  }
}
