import type { List, ListVisibility } from './types.mts'

export function rowToList(row: Record<string, unknown>): List {
  return {
    __entity_type: 'list',
    id: row.id as string,
    owner_user_id: row.owner_user_id as string,
    name: row.name as string,
    description: (row.description as string | null) ?? null,
    visibility: row.visibility as ListVisibility,
    created_at: row.created_at as Date,
    updated_at: row.updated_at as Date,
    removed_at: (row.removed_at as Date | null) ?? null,
  }
}
