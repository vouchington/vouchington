import { randomUUID } from 'node:crypto'
import { write, registerPostCommitAction, type TransactionQuery } from '@data-stores/psql'
import { primaryCacheValkeyClient } from '@data-stores/valkey/clients'
import { caches } from '@services/entity-cache/caches'
import { deleteFromCachesInChunks } from '@services/entity-cache/invalidate'
import type { HackerNewsLookupTarget } from './hacker-news-lookup-state.mts'
import type { HackerNewsReferenceCounts } from './hacker-news-references-types.mts'

type State = HackerNewsLookupTarget & HackerNewsReferenceCounts
const generationKey = 'hacker_news_roots:generation'

async function rootGeneration(): Promise<string> {
  const current = await primaryCacheValkeyClient.get(generationKey)
  if (current) return String(current)
  const generation = randomUUID()
  if (
    await primaryCacheValkeyClient.set(generationKey, generation, {
      conditionalSet: 'onlyIfDoesNotExist',
    })
  )
    return generation
  const winner = await primaryCacheValkeyClient.get(generationKey)
  if (!winner) throw new Error('Hacker News root generation unavailable')
  return String(winner)
}

// Moving an existing root can flatten an unbounded number of incoming aliases. Rotate only
// the pointer namespace then. Canonical totals and items are still reusable across aliases.
export async function invalidateHackerNewsRoots(ids: string[], flattened: boolean) {
  if (flattened) {
    await primaryCacheValkeyClient.set(generationKey, randomUUID())
    return
  }
  const generation = await rootGeneration()
  await caches.hacker_news_roots.delete(...ids.map(id => ({ id, generation })))
}

export function invalidateHackerNewsAfterCommit(query: TransactionQuery, ids: string[]) {
  if (!ids.length) return
  registerPostCommitAction(query, () =>
    deleteFromCachesInChunks([
      { cache: caches.hacker_news_state, keys: ids },
      { cache: caches.hacker_news_items, keys: ids },
    ]),
  )
}

const getRoots = caches.hacker_news_roots.cacheGetByAnyBatch<string>(async keys => {
  const { rows } = await write<{ id: string; root: string }>(
    `/* getHackerNewsRoots */
    SELECT id, COALESCE(canonical_url_id,id) AS root FROM urls WHERE id = ANY($1::uuid[])`,
    [keys.map(key => key.id)],
  )
  const byId = new Map(rows.map(row => [row.id, row.root]))
  return keys.map(key => byId.get(key.id) ?? null)
})

const getStates = caches.hacker_news_state.cacheGetByAnyBatch<State>(async ids => {
  const { rows } = await write<State>(
    `/* getHackerNewsState */
     SELECT u.id, u.url, u.created_at, t.looked_up_at,
       COALESCE(t.story_count,0) AS story_count, COALESCE(t.comment_count,0) AS comment_count
     FROM urls u LEFT JOIN url_hacker_news_totals t ON t.url_id=u.id
     WHERE u.id=ANY($1::uuid[])`,
    [ids],
  )
  const byId = new Map(rows.map(row => [row.id, row]))
  return ids.map(id => byId.get(id) ?? null)
})

/** One bounded slice, keyed by requested URL even when several share a terminal root. */
export async function getHackerNewsState(ids: string[]) {
  const generation = await rootGeneration()
  const roots = await getRoots(ids.map(id => ({ id, generation })))
  const states = await getStates(roots.filter((id): id is string => !!id))
  const result = new Map<string, State>()
  let index = 0
  roots.forEach((root, i) => {
    if (!root) return
    const state = states[index++]
    if (state) result.set(ids[i]!, state)
  })
  return result
}
