import { buildUserViewsSql } from './2025-01-01-view-users.mts'

export function buildGeneratedViewSources() {
  return [{ name: '2025-01-01-view-users.mts', sql: buildUserViewsSql() }]
}
