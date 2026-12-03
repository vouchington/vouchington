export const sessionLocalRead = {
  fileName: 'backend/services/items/read-session-items.mts',
  source:
    "import type { PoolClient } from '@data-stores/psql'; export async function readSessionItems(client: PoolClient, relation: string) { return client.query(`/* readSessionItems */ SELECT id FROM ${relation}`) }",
}
