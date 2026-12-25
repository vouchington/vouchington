import type { OwnedTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { createStory } from '../create.mts'
import { recordStoryPostPublicationChanges } from '../publication-change.mts'
import { refreshStoryPostForStory } from '../refresh-story-post.mts'
import { deriveNewStoryMetadata } from './metadata.mts'

type ClusterItem = {
  id: string
  story_id: string | null
  story_locked_at: Date | null
  published_at: Date
  title: string | undefined
  content_sha256: Buffer | null
}

export type StoryClusteringEffects =
  | { kind: 'none' }
  | { kind: 'skipped'; reason: 'item_unavailable' | 'candidate_unavailable' | 'story_unavailable' }
  | { kind: 'joined'; storyId: string }
  | { kind: 'created'; storyId: string }

export async function readClusterItem(
  query: OwnedTransaction,
  rssFeedItemId: string,
): Promise<ClusterItem | null> {
  const { rows } = await query<ClusterItem>(
    sql`/* readStoryClusteringItem */
    SELECT id, story_id, story_locked_at, published_at, data->>'title' AS title,
      gemini_embedding_2_content_sha256 AS content_sha256
    FROM rss_feed_items
    WHERE id = ${rssFeedItemId} AND deleted_at IS NULL`,
  )
  return rows[0] ?? null
}

/** An item that can still be moved into a story: not in one, and not locked out by an admin. */
export function isClusterable(item: ClusterItem): boolean {
  return item.story_id === null && item.story_locked_at === null
}

/**
 * Refreshes the story's post and records the publication change in the same transaction as the
 * membership change, so a story post can never show membership that did not commit.
 */
async function refreshClusteredStory(query: OwnedTransaction, storyId: string): Promise<void> {
  const result = await refreshStoryPostForStory(storyId, { query })
  await recordStoryPostPublicationChanges(query, storyId, result?.impactedTopicIds)
}

/** Adds an eligible item to a story that is live at the membership write's snapshot. */
export async function joinExistingStory(
  query: OwnedTransaction,
  itemId: string,
  storyId: string,
  inputSha256: Buffer,
  candidateId?: string,
): Promise<StoryClusteringEffects> {
  const assigned = await query(sql`/* assignStoryClusteringItem */
    UPDATE rss_feed_items
    SET story_id = ${storyId}
    WHERE id = ${itemId} AND deleted_at IS NULL AND story_id IS NULL AND story_locked_at IS NULL
      AND gemini_embedding_2_content_sha256 = ${inputSha256}
      AND EXISTS (
        SELECT 1 FROM stories WHERE id = ${storyId} AND deleted_at IS NULL
      )
      AND (
        ${candidateId ?? null}::uuid IS NULL OR EXISTS (
          SELECT 1 FROM rss_feed_items candidate
          WHERE candidate.id = ${candidateId ?? null}::uuid
            AND candidate.story_id = ${storyId}
            AND candidate.deleted_at IS NULL AND candidate.story_locked_at IS NULL
        )
      )`)
  if (assigned.rowCount !== 1) {
    const { rows } = await query(sql`/* joinStoryClusteringStory */
      SELECT id FROM stories WHERE id = ${storyId} AND deleted_at IS NULL`)
    if (rows.length === 0) return { kind: 'skipped', reason: 'story_unavailable' }
    return { kind: 'skipped', reason: candidateId ? 'candidate_unavailable' : 'item_unavailable' }
  }
  await refreshClusteredStory(query, storyId)
  return { kind: 'joined', storyId }
}

/**
 * Decides what is left to do after a founding write fell short, from what the competing write
 * committed. Throws when no such change explains it.
 */
async function resolveLostFoundingPair(
  query: OwnedTransaction,
  incomingId: string,
  selectedId: string,
  inputSha256: Buffer,
): Promise<StoryClusteringEffects> {
  const incoming = await readClusterItem(query, incomingId)
  if (!incoming || !isClusterable(incoming) || !incoming.content_sha256?.equals(inputSha256))
    return { kind: 'skipped', reason: 'item_unavailable' }
  const selected = await readClusterItem(query, selectedId)
  if (!selected || selected.story_locked_at !== null)
    return { kind: 'skipped', reason: 'candidate_unavailable' }
  if (selected.story_id === null)
    throw new Error('Story clustering could not assign both founding members')
  return joinExistingStory(query, incomingId, selected.story_id, inputSha256, selectedId)
}

async function createStoryBehindSavepoint(
  query: OwnedTransaction,
  metadata: Parameters<typeof createStory>[0],
) {
  await query(sql`/* saveStoryClusteringPair */ SAVEPOINT story_clustering_pair`)
  return createStory(metadata, { query })
}

/**
 * Founds a story from two clusterable items; both must land in it or neither does. Another writer
 * can change either item after they were read, so the founding writes sit behind a savepoint and a
 * lost race takes the new story back before deciding again.
 */
export async function createStoryFromPair(
  query: OwnedTransaction,
  incoming: ClusterItem,
  selected: ClusterItem,
  inputSha256: Buffer,
): Promise<StoryClusteringEffects> {
  const metadata = deriveNewStoryMetadata({
    incomingPublishedAt: incoming.published_at,
    selectedItem: selected,
  })
  const story = await createStoryBehindSavepoint(query, metadata)
  const assigned = await query(sql`/* assignStoryClusteringPair */
    UPDATE rss_feed_items
    SET story_id = ${story.id}
    WHERE id = ANY(${[incoming.id, selected.id]}::uuid[])
      AND deleted_at IS NULL AND story_id IS NULL AND story_locked_at IS NULL
      AND (id <> ${incoming.id} OR gemini_embedding_2_content_sha256 = ${inputSha256})
      AND EXISTS (SELECT 1 FROM stories WHERE id = ${story.id} AND deleted_at IS NULL)
  `)
  if (assigned.rowCount !== 2) {
    await query(sql`/* rollbackStoryClusteringPair */ ROLLBACK TO SAVEPOINT story_clustering_pair`)
    return resolveLostFoundingPair(query, incoming.id, selected.id, inputSha256)
  }
  await refreshClusteredStory(query, story.id)
  return { kind: 'created', storyId: story.id }
}
