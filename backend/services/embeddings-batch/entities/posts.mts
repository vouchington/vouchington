import { createPendingScan, type PendingScanOptions } from './scan-options.mts'
import { createAsyncGeneratorFromCursor } from '@data-stores/psql'
import { createPostTextEmbeddingContent } from '@services/posts/content'
import type { Post } from '@services/posts/types'
import type { BatchUpdateItem } from '@services/embeddings/batch/types'
import { applyBatchUpdates } from '../orchestrator/save.mts'
import {
  copyExistingEmbeddings,
  type EmbeddingReconciliationOptions,
  type EmbeddingReconciliationPage,
} from '../orchestrator/reconcile-existing.mts'
import { activeBatchMembershipExistsClause } from '@services/embeddings/batch/membership-targets'
import {
  reusableEmbeddingMissingClause,
  streamPendingEntities,
  type PendingEntity,
} from './shared.mts'
import * as banEvasion from '@services/posts/ban-evasion-embedding-enqueues'

type PendingPost = PendingEntity

export async function copyExistingPostEmbeddings(
  options: EmbeddingReconciliationOptions = {},
): Promise<EmbeddingReconciliationPage> {
  const page = await copyExistingEmbeddings('posts', options)
  await banEvasion.enqueueBanEvasionDetectionForEmbeddedFirstCommunityPosts(page.updatedIds)
  return page
}

export async function* streamPendingPosts(
  options: PendingScanOptions = {},
): AsyncGenerator<PendingPost, void, unknown> {
  const scan = createPendingScan(options)
  const query = `/* streamPendingPosts */
    SELECT
      p.id,
      vp.title,
      vp.markdown,
      vp.post_type,
      vp.ai_summary_markdown,
      vp.experience_bonus_requirements,
      vp.experience_outcome_text,
      vp.topic_recommendation
    FROM posts p
    JOIN view_posts vp ON vp.id = p.id
    WHERE p.id < $1::uuid AND ($2::uuid IS NULL OR p.id < $2::uuid)
      AND p.deleted_at IS NULL
      AND (
        p.gemini_embedding_2_input_sha256 IS NULL
        OR p.gemini_embedding_2_input_sha256 != p.gemini_embedding_2_content_sha256
      )
      AND ${reusableEmbeddingMissingClause('p')}
      AND NOT ${activeBatchMembershipExistsClause('posts', 'p.id')}
    ORDER BY p.id DESC
  `

  yield* streamPendingEntities<{
    id: string
    title: string
    markdown: string
    post_type: string
    ai_summary_markdown?: string
    experience_bonus_requirements: string | null
    experience_outcome_text: string | null
    topic_recommendation?: Post['topic_recommendation']
  }>(
    createAsyncGeneratorFromCursor<{
      id: string
      title: string
      markdown: string
      post_type: string
      ai_summary_markdown?: string
      experience_bonus_requirements: string | null
      experience_outcome_text: string | null
      topic_recommendation?: Post['topic_recommendation']
    }>(query, [scan.upperId, scan.afterId], {
      batchSize: scan.limits.batchSize,
      maxRows: scan.limits.maxRows,
      onComplete: scan.complete,
    }),
    row =>
      createPostTextEmbeddingContent({
        title: row.title || '',
        markdown: row.markdown || '',
        post_type: row.post_type as Post['post_type'],
        ai_summary_markdown: row.ai_summary_markdown ?? undefined,
        structured_data: {
          bonus_requirements: row.experience_bonus_requirements,
          outcome_text: row.experience_outcome_text,
        },
        topic_recommendation: row.topic_recommendation ?? undefined,
      }),
  )
}

export async function applyPostBatchUpdates(items: BatchUpdateItem[]): Promise<void> {
  const updatedIds = await applyBatchUpdates('posts', items)
  await banEvasion.enqueueBanEvasionDetectionForEmbeddedFirstCommunityPosts(updatedIds)
}
