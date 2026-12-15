import { imageIdRead } from '../plan-index-reads.mts'
import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { insertImageUploadRecord } from '@services/images/create-upload-url'
import {
  claimImageUpload,
  persistPromotedImageKey,
  markImageUploadSourceDeleted,
} from '@services/images/complete-upload-state'
import { insertStoryPostRecord } from '@services/posts/create-story-post'
import { createPostStory } from '@services/stories/update'
import { runAndCapture, seedUser } from '../run-support.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { withRolledBackCapture } from './rollback-capture.mts'

export async function runContentAuthoritySnapshotScenarios(): Promise<void> {
  const imageId = randomUUID()
  const sha = Buffer.alloc(32, 1)
  await using transaction = await beginTransaction()
  const story = await transaction<{ id: string }>(
    `/* seedContentAuthorityStory */ INSERT INTO stories (title) VALUES ('Authority snapshot') RETURNING id`,
  )
  const storyId = story.rows[0]!.id
  const author = await transaction<{ id: string }>(
    `/* findContentAuthorityAuthor */ SELECT id FROM users WHERE username = 'story-teller' AND deleted_at IS NULL`,
  )
  if (!author.rows[0]) throw new Error('Expected the canonical story-teller system user')
  const authorId = author.rows[0].id
  registerScenarioContract('image-upload-owner-snapshot', {
    expectations: [
      {
        ...imageIdRead,
        keyedWrite: { name: 'createImageUploadUrl', operation: 'InsertFromOwner' },
      },
      { kind: 'maxProcessedRows', relation: 'users', max: 2 },
      { kind: 'maxProcessedRows', relation: 'images', max: 4 },
    ],
  })
  await runAndCapture(
    'image-upload-owner-snapshot',
    () =>
      withRolledBackCapture(transaction, () =>
        insertImageUploadRecord(transaction, seedUser.id, imageId),
      ),
    undefined,
    'createImageUploadUrl',
    { transaction },
  )
  await transaction(
    `/* seedContentAuthorityImage */ INSERT INTO images
      (id, created_by_id, s3_key, data, upload_staged_at) VALUES ($1::uuid, $2::uuid, $1::text, '{}', now())`,
    [imageId, seedUser.id],
  )
  registerScenarioContract('image-claim-owner-snapshot', {
    expectations: [
      {
        ...imageIdRead,
        alternateIndex: 'idx_images__upload_in_flight',
        lookupQueries: ['claimImageUpload:read', 'claimImageUpload:update'],
        keyedWrite: { name: 'claimImageUpload:update', operation: 'Update' },
      },
      { kind: 'maxProcessedRows', relation: 'users', max: 2 },
      { kind: 'maxProcessedRows', relation: 'images', max: 4 },
    ],
  })
  await runAndCapture(
    'image-claim-owner-snapshot',
    () => claimImageUpload(seedUser.id, imageId, { query: transaction }),
    undefined,
    ['assertActiveUploadUser', 'claimImageUpload:read', 'claimImageUpload:update'],
    {
      transaction,
      afterCapture: async () => {
        await transaction(
          '/* resetContentAuthorityClaim */ UPDATE images SET upload_started_at = NULL WHERE id = $1',
          [imageId],
        )
      },
    },
  )
  await transaction(
    '/* seedContentAuthorityPromotion */ UPDATE images SET upload_started_at = now(), sha_256 = $2 WHERE id = $1',
    [imageId, sha],
  )
  registerScenarioContract('image-promotion-owner-snapshot', {
    expectations: [
      {
        ...imageIdRead,
        alternateIndex: 'idx_images__upload_in_flight',
        lookupQueries: ['persistPromotedImageKey:creator', 'persistPromotedImageKey:update'],
        keyedWrite: { name: 'persistPromotedImageKey:update', operation: 'Update' },
      },
      { kind: 'maxProcessedRows', relation: 'users', max: 2 },
      { kind: 'maxProcessedRows', relation: 'images', max: 4 },
    ],
  })
  await runAndCapture(
    'image-promotion-owner-snapshot',
    () => persistPromotedImageKey(imageId, sha, 'promoted-authority', { query: transaction }),
    undefined,
    ['persistPromotedImageKey:creator', 'assertActiveUploadUser', 'persistPromotedImageKey:update'],
    { transaction },
  )
  registerScenarioContract('image-source-written-rows', {
    allowEmptyResult: true,
    expectations: [
      {
        ...imageIdRead,
        keyedWrite: { name: 'markImageUploadSourcesDeleted:update', operation: 'Update' },
      },
      { kind: 'maxProcessedRows', relation: 'images', max: 4 },
    ],
  })
  await runAndCapture(
    'image-source-written-rows',
    () => markImageUploadSourceDeleted(imageId, { query: transaction }),
    undefined,
    ['markImageUploadSourcesDeleted:update'],
    {
      transaction,
      afterCapture: async () => {
        await transaction(
          '/* resetContentAuthoritySource */ UPDATE images SET upload_source_deleted_at = NULL WHERE id = $1',
          [imageId],
        )
      },
    },
  )
  registerScenarioContract('story-post-author-snapshot', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'users', max: 2 },
      { kind: 'maxProcessedRows', relation: 'posts', max: 2 },
    ],
  })
  const input = {
    title: 'Authority snapshot',
    aiSummaryMarkdown: '',
    createdById: authorId,
    embeddingContentSha: sha,
    moderationContentSha: sha,
  }
  await runAndCapture(
    'story-post-author-snapshot',
    () =>
      withRolledBackCapture(transaction, () =>
        insertStoryPostRecord(input, { query: transaction }),
      ),
    undefined,
    'insertStoryPostRecord',
    { transaction },
  )
  const { id: postId } = await insertStoryPostRecord(input, { query: transaction })
  registerScenarioContract('story-post-parent-snapshot', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'stories', max: 2 },
      { kind: 'maxProcessedRows', relation: 'story_posts', max: 2 },
    ],
  })
  await runAndCapture(
    'story-post-parent-snapshot',
    () =>
      withRolledBackCapture(transaction, () =>
        createPostStory(postId, storyId, seedUser.id, { query: transaction }),
      ),
    undefined,
    'createPostStory',
    { transaction },
  )
}
