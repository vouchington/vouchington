import { randomUUID } from 'node:crypto'
import { Response } from 'undici'
import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  createStoryFromPair,
  joinExistingStory,
  readClusterItem,
} from '../services/stories/clustering/membership.mts'
import {
  createStoryClusteringItem,
  makeStoryClusteringVectors,
} from './data-stores/psql/classifier-runs/story-clustering-fixture.mts'
import { reviseStoryClusteringItem } from './data-stores/psql/classifier-runs/story-clustering-edits.mts'
import { createTestRssFeed } from './rss-feed-create.mts'
import { decisionResponseBody, readAskedQuestions } from './structured-decision-dialect.mts'
import { setTestItemStoryId, setTestItemStoryLocked } from './entities/stories.mts'
import { runBeforePostgresStatementForTest } from './injected-failures.mts'

/** Commits new item content on a separate connection just before a story is founded. */
export function commitCompetingStoryRevision(itemId: string): () => void {
  return runBeforePostgresStatementForTest('/* assignStoryClusteringPair', async () => {
    await reviseStoryClusteringItem(itemId)
  })
}

/** Commits an admin's story lock on a separate connection just before a story is founded. */
export function commitCompetingStoryLock(itemId: string): () => void {
  return runBeforePostgresStatementForTest('/* assignStoryClusteringPair', () =>
    setTestItemStoryLocked(itemId, true),
  )
}

/** Commits a competing membership write on a separate connection while clustering is paused. */
export function commitCompetingStoryMembership(
  assignment: 'join' | 'pair',
  candidateId: string,
  storyId: string,
): () => void {
  const marker = assignment === 'join' ? 'assignStoryClusteringItem' : 'assignStoryClusteringPair'
  return runBeforePostgresStatementForTest(`/* ${marker}`, () =>
    setTestItemStoryId(candidateId, storyId),
  )
}

export async function attemptStoryClusteringJoin(itemId: string, storyId: string, digest: Buffer) {
  await using query = await beginTransaction()
  const result = await joinExistingStory(query, itemId, storyId, digest)
  await query.commit()
  return result
}

/**
 * Names one item as both founders, so the founding write updates one row although nothing about
 * the item changed: a short write that no competing writer explains.
 */
export async function attemptStoryClusteringSelfPair(itemId: string, digest: Buffer) {
  await using query = await beginTransaction()
  const founder = (await readClusterItem(query, itemId))!
  const result = await createStoryFromPair(query, founder, founder, digest)
  await query.commit()
  return result
}

export async function storyExistsWithTitle(title: string): Promise<boolean> {
  const { rows } = await write<{ exists: boolean }>(sql`/* storyExistsWithTitle */
    SELECT EXISTS (SELECT 1 FROM stories WHERE title = ${title})`)
  return rows[0]!.exists
}

/** An embedded incoming item with a standalone neighbor close enough to be captured. */
export async function createIncomingWithStoryNeighbor(neighborTitle?: string) {
  const { unit, near, at } = makeStoryClusteringVectors()
  const feed = await createTestRssFeed({})
  const neighbor = await createStoryClusteringItem({
    feedId: feed.id,
    embedding: near,
    title: neighborTitle,
  })
  const incoming = await createStoryClusteringItem({ feedId: feed.id, embedding: unit })
  return { feed, neighbor, incoming, at }
}

export function storyClusteringDecisionResponse(
  init: Parameters<typeof readAskedQuestions>[0],
  choose: (criteria: string[]) => string,
) {
  const answers = Object.entries(readAskedQuestions(init)).map(([id, question]) => {
    const criteria = Object.keys(question.criteria)
    const choice = choose(criteria)
    const rest = 0.1 / (criteria.length - 1)
    const probabilities = Object.fromEntries(
      criteria.map(key => [key, key === choice ? 0.9 : rest]),
    )
    return { id, type: 'choice', choice, confidence: 0.9, probabilities }
  })
  return Response.json(
    decisionResponseBody(init, {
      id: `decision-${randomUUID()}`,
      usage: { input_tokens: 12, output_tokens: 0, cost: 0 },
      answers,
    }),
  )
}
