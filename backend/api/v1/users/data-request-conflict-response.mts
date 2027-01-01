import type { UserDataRequest } from '@services/account-data-requests'

export const ACTIVE_EXPORT_CONFLICT_ERROR = 'A data export is already in progress'

export function activeRequestConflict(existing: UserDataRequest | null) {
  if (!existing) {
    return { error: ACTIVE_EXPORT_CONFLICT_ERROR }
  }

  return {
    error: ACTIVE_EXPORT_CONFLICT_ERROR,
    id: existing.id,
    status: existing.status,
    created_at: existing.created_at,
    expires_at: existing.expires_at ?? null,
  }
}
