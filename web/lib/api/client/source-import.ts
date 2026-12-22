'use client'

import type { CreateSourceResponseBody } from '@/types/api-responses'
import type { Translator } from '@ts-shared/ui-messages'
import { ApiError } from '@vouchington/api-client'
import type { ImportResult } from './import-export'
import { IMPORT_FAILURE_REASONS } from './import-failures'
import { streamImportProgress } from './import-stream'

export type SourceImportCompletion = { entityId: string; topicSlug?: string }

export function getSourceImportErrorMessages(t: Translator): Record<string, string> {
  return Object.fromEntries(
    Object.entries(IMPORT_FAILURE_REASONS).map(([code, key]) => [code, t(key)]),
  )
}

/** Follow the accepted import before resolving its completed feed and optional navigation slug. */
export async function waitForSourceImport(
  submission: CreateSourceResponseBody,
  signal?: AbortSignal,
): Promise<SourceImportCompletion> {
  let row: ImportResult | undefined
  await streamImportProgress(
    submission.import.id,
    () => {},
    signal,
    status => {
      row = status.rows[0]
    },
  )
  signal?.throwIfAborted()
  if (row?.status === 'error') {
    throw new ApiError('Source import failed', 422, { code: row.error_code ?? 'IMPORT_FAILED' })
  }
  if (!row?.entity_id || row.status === 'pending') {
    throw new Error('Source import failed')
  }
  return { entityId: row.entity_id, ...(row.topic_slug ? { topicSlug: row.topic_slug } : {}) }
}
