import { createHash } from 'node:crypto'
import { createCodedError } from '@vouchington/sentry'
import { IDEMPOTENCY_KEY_REUSED } from '@modules/on-error/error-codes'

// Hash the normalized original inputs. Edits to the entity must never change which request created it.
export function creationFingerprint(key: string | null, fields: readonly (string | null)[]) {
  return key === null ? null : createHash('sha256').update(JSON.stringify(fields)).digest()
}

export function requireCreationReplay<T>(row: T | undefined): T {
  if (!row)
    throw createCodedError(
      409,
      'This Idempotency-Key was already used for a different request.',
      IDEMPOTENCY_KEY_REUSED,
    )
  return row
}
