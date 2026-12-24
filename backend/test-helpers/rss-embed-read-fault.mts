import { v7 as uuidv7 } from 'uuid'
import { readPool, writePool, type PoolClient } from '@data-stores/psql'

// Ends the ID of an article whose embed read PostgreSQL refuses, in the Playwright API process.
const FAULT_ID_SUFFIX = 'fa17fa17fa17'

export function newUnreadableEmbedItemId(createdAt: Date): string {
  return `${uuidv7({ msecs: createdAt.getTime() }).slice(0, -FAULT_ID_SUFFIX.length)}${FAULT_ID_SUFFIX}`
}

/**
 * Makes the real embed query fail when it reads one marked article alone, as the item endpoint
 * does. A read that binds several IDs stays healthy, so seed other articles beside it in a list.
 */
export function installRssEmbedReadFault(): void {
  const hooked = new WeakSet<PoolClient>()
  const hook = (client: PoolClient) => {
    if (hooked.has(client)) return
    hooked.add(client)
    const query = client.query as (...args: unknown[]) => unknown
    client.query = ((...args: unknown[]) => {
      const [statement, values] = readStatement(args)
      const itemIds = values?.[0]
      if (
        statement.includes('/* getRssFeedItemEmbedsByItems */') &&
        Array.isArray(itemIds) &&
        itemIds.length === 1 &&
        String(itemIds[0]).endsWith(FAULT_ID_SUFFIX)
      ) {
        // The access flag is a boolean parameter, so PostgreSQL rejects the statement itself.
        values![1] = 'not-a-boolean'
      }
      return query.apply(client, args)
    }) as PoolClient['query']
  }
  readPool.on('acquire', hook)
  writePool.on('acquire', hook)
}

function readStatement(args: unknown[]): [string, unknown[] | undefined] {
  const [first, second] = args
  if (typeof first === 'string') return [first, Array.isArray(second) ? second : undefined]
  const config = first as { text?: string; values?: unknown[] }
  return [config.text ?? '', config.values ?? (Array.isArray(second) ? second : undefined)]
}
