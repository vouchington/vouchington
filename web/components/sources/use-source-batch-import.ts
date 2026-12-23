'use client'

import { useState } from 'react'
import { importRssFeeds, type ImportResult } from '@/lib/api/client/import-export'
import { loadImportFailures } from '@/lib/api/client/import-failures'
import { streamImportProgress, type ImportProgress } from '@/lib/api/client/import-stream'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error/on-error'

/** Imports several feed addresses at once and keeps the ones that failed. */
export function useSourceBatchImport() {
  const t = useTranslations()
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [failures, setFailures] = useState<ImportResult[]>([])

  function reset() {
    setProgress(null)
    setFailures([])
  }

  /** Rejects when the import is refused; returns a message when it started but was not followed. */
  async function run(
    urls: string[],
    signal: AbortSignal,
    onAccepted: () => void,
  ): Promise<string | null> {
    const data = await importRssFeeds({ urls, should_follow_imported_feeds: true })
    const batchId = data.import.id
    onAccepted()
    setProgress({
      batchId,
      completed: 0,
      failed: 0,
      skipped: 0,
      total: data.import.total_rows,
      done: false,
    })
    let notImported = 0
    try {
      await streamImportProgress(
        batchId,
        next => {
          notImported = next.failed + next.skipped
          setProgress(next)
        },
        signal,
      )
    } catch (err) {
      return describe(
        err,
        signal,
        t('extracted.sources.createSourceForm.importStreamDisconnected_2a261662'),
      )
    }
    if (notImported === 0) return null
    try {
      await loadImportFailures(batchId, signal, page =>
        setFailures(previous => [...previous, ...page]),
      )
      return null
    } catch (err) {
      return describe(err, signal, t('shared.importResult.failuresNotLoaded'))
    }
  }

  return { progress, failures, reset, clearFailures: () => setFailures([]), run }
}

function describe(err: unknown, signal: AbortSignal, fallback: string): string | null {
  if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) return null
  return onError(err, { fallback, display: 'inline' })
}
