import { describe, expect, it } from 'vitest'
import type { UserDataRequest } from '@services/account-data-requests'
import {
  ACTIVE_EXPORT_CONFLICT_ERROR,
  activeRequestConflict,
} from '../data-request-conflict-response.mts'

function makeDataRequest(overrides: Partial<UserDataRequest> = {}): UserDataRequest {
  const createdAt = new Date('2027-01-01T00:00:00.000Z')
  return {
    id: '019b7a2a-0000-7000-8000-000000000001',
    user_id: '019b7a2a-0000-7000-8000-000000000002',
    requested_by_id: '019b7a2a-0000-7000-8000-000000000002',
    queued_at: createdAt,
    processing_attempt_id: '019b7a2a-0000-7000-8000-000000000003',
    dispatched_at: createdAt,
    processing_attempts: 1,
    processing_started_at: null,
    completed_at: null,
    failed_at: null,
    last_error_message: null,
    s3_key: null,
    expires_at: null,
    created_at: createdAt,
    updated_at: createdAt,
    status: 'pending',
    ...overrides,
  }
}

describe('activeRequestConflict', () => {
  it('returns only the error message when a raced active request is no longer active on re-read', () => {
    expect(activeRequestConflict(null)).toStrictEqual({
      error: ACTIVE_EXPORT_CONFLICT_ERROR,
    })
  })

  it('returns active request metadata with null expires_at when unset', () => {
    const existing = makeDataRequest({ expires_at: null })

    expect(activeRequestConflict(existing)).toStrictEqual({
      error: ACTIVE_EXPORT_CONFLICT_ERROR,
      id: existing.id,
      status: existing.status,
      created_at: existing.created_at,
      expires_at: null,
    })
  })

  it('preserves expires_at when set on the existing request', () => {
    const expiresAt = new Date('2027-01-08T00:00:00.000Z')
    const existing = makeDataRequest({ status: 'ready', expires_at: expiresAt })

    expect(activeRequestConflict(existing)).toStrictEqual({
      error: ACTIVE_EXPORT_CONFLICT_ERROR,
      id: existing.id,
      status: existing.status,
      created_at: existing.created_at,
      expires_at: expiresAt,
    })
  })
})
