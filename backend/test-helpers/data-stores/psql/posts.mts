import { read, write } from '@data-stores/psql'
import { POST_MODERATION_POLICY_REVISION } from '@voucha/types/entities/post-moderation'
import sql from 'sql-template-strings'

// @data-stores/psql cannot depend on @voucha/test-helpers (see users.mts in this directory for why).
// This duplicates the minimum of test-helpers' insertTestPost that view-users.test.mts actually
// reads: view_posts.created_by/created_by_id. It skips options (urlId, community, embeddings, slug)
// that view-users.test.mts never sets. clearance is still approved explicitly even though
// view_posts does not filter on it today, to stay correct if that view ever adds a clearance
// filter.
export async function insertLocalTestPost(data: {
  title: string
  markdown: string
  createdById: string
}): Promise<string> {
  const sha256 = `\\x${'0'.repeat(64)}`
  const { rows } = await write<{ id: string }>(
    sql`/* insertLocalTestPost */
    INSERT INTO posts (
      post_type, title, markdown, created_by_id,
      gemini_embedding_2_content_sha256,
      llm_moderation_content_sha256,
      created_via
    , bedrock_nova_multimodal_v1_content_sha256) VALUES (
      'discussion', ${data.title}, ${data.markdown}, ${data.createdById},
      ${sha256}, ${sha256},
      'system'
    , ${sha256})
    RETURNING id
  `,
  )
  const postId = rows[0]!.id

  await write(
    sql`/* insertLocalTestPost:clearance */
    WITH inserted_change AS (
      INSERT INTO post_clearance_changes (post_id, change_type, changed_by_id)
      VALUES (${postId}, 'approve', ${data.createdById})
      RETURNING id, created_at
    )
    UPDATE posts
    SET clearance_version = posts.clearance_version + 1, clearance_changed_at = inserted_change.created_at,
      approved_at = inserted_change.created_at
    FROM inserted_change
    WHERE posts.id = ${postId}
  `,
  )

  return postId
}

export async function recordLocalTestPostOpenAIModerationDisposition(
  postId: string,
  disposition: 'pass' | 'review',
): Promise<void> {
  await write(sql`/* recordLocalTestPostOpenAIModerationDisposition */
    WITH version AS (
      INSERT INTO post_moderation_versions (post_id, content_sha256, policy_revision)
      SELECT id, llm_moderation_content_sha256, ${POST_MODERATION_POLICY_REVISION}
      FROM posts
      WHERE id = ${postId}
      ON CONFLICT (post_id, content_sha256, policy_revision)
      DO UPDATE SET post_id = EXCLUDED.post_id
      RETURNING id
    )
    INSERT INTO post_moderation_dispositions (
      version_id, source, disposition, reason_code, evidence
    )
    SELECT version.id, 'openai_omni', ${disposition}::post_moderation_disposition_types,
      'test_provider_result', '{}'::jsonb
    FROM version
  `)
}

export async function queryLocalTestPostOpenAIModerationFlag(
  postId: string,
): Promise<boolean | null | undefined> {
  const { rows } = await read<{ is_flagged_by_openai_omni_moderation: boolean | null }>(sql`
    /* queryLocalTestPostOpenAIModerationFlag */
    SELECT is_flagged_by_openai_omni_moderation
    FROM view_posts
    WHERE id = ${postId}
    LIMIT 1
  `)
  return rows[0]?.is_flagged_by_openai_omni_moderation
}

export async function queryLocalTestViewPostsDefinition(): Promise<string> {
  const { rows } = await read<{ definition: string }>(sql`/* queryLocalTestViewPostsDefinition */
    SELECT pg_get_viewdef('view_posts'::regclass, TRUE) AS definition
  `)
  return rows[0]!.definition
}

export async function queryLocalTestPostImageIds(postId: string): Promise<string[]> {
  const { rows } = await read<{ image_id: string }>(sql`
    /* queryLocalTestPostImageIds */
    SELECT image->>'image_id' AS image_id
    FROM view_posts, json_array_elements(images) AS image
    WHERE id = ${postId}
  `)
  return rows.map(row => row.image_id)
}

export async function completeLocalTestImagePlacementDeliveryRecord(input: {
  placementId: string
  revision: number
  imageId: string
}): Promise<void> {
  await write(sql`
    /* completeLocalTestImagePlacementDeliveryRecord */
    INSERT INTO media_delivery_registry_changes(media_delivery_registry_record_id, generation, change_type, completed_at)
    SELECT media_delivery_registry_record_id, generation, 'completed', CURRENT_TIMESTAMP FROM view_media_delivery_registry_current_records
    WHERE placement_id = ${input.placementId}::uuid AND placement_revision = ${input.revision}
      AND image_id = ${input.imageId}::uuid
      AND desired_state = 'allow'
  `)
}
