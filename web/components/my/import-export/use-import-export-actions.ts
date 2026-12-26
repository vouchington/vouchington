'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import {
  exportRssFeeds,
  importRssFeeds,
  exportTopics,
  importTopics,
  preflightExport,
  type RssFeedContentType,
} from '@/lib/api/client/import-export'
import { loadImportFailures } from '@/lib/api/client/import-failures'
import { streamImportProgress } from '@/lib/api/client/import-stream'
import onError, { onSuccess } from '@/lib/on-error'
import type { Action, State } from './import-export-state'
import { summarizeTopicImport } from './topic-import-message'

// The API's absolute ceiling for `import_max_body_bytes`.
const MAX_IMPORT_FILE_BYTES = 16 * 1024 * 1024

interface Options {
  isTopics: boolean
  selectedType: RssFeedContentType | 'all'
  state: State
  dispatch: (action: Action) => void
}

export function useImportExportActions({ isTopics, selectedType, state, dispatch }: Options) {
  const t = useTranslations()
  const abortControllerRef = useRef<AbortController | null>(null)

  useEffect(() => () => abortControllerRef.current?.abort(), [])

  async function startImportStream(batchId: string, total: number) {
    abortControllerRef.current?.abort()
    const controller = new AbortController()
    abortControllerRef.current = controller
    dispatch({
      importProgress: { batchId, completed: 0, failed: 0, skipped: 0, total, done: false },
    })
    try {
      let notImported = 0
      await streamImportProgress(
        batchId,
        progress => {
          notImported = progress.failed + progress.skipped
          dispatch({ importProgress: progress })
        },
        controller.signal,
      )
      if (notImported > 0) await showFailures(batchId, controller.signal)
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      onError(err, {
        fallback: t('extracted.sources.createSourceForm.importStreamDisconnected_2a261662'),
      })
    } finally {
      if (!controller.signal.aborted) dispatch({ importingFeeds: false })
    }
  }

  async function showFailures(batchId: string, signal: AbortSignal) {
    try {
      await loadImportFailures(batchId, signal, failures =>
        dispatch(({ importFailures }) => ({ importFailures: [...importFailures, ...failures] })),
      )
    } catch (err) {
      if (signal.aborted) return
      onError(err, { fallback: t('shared.importResult.failuresNotLoaded') })
    }
  }

  function handlePutBack() {
    dispatch(({ rssFeedUrls, importFailures }) => ({
      rssFeedUrls: [rssFeedUrls.trim(), ...importFailures.map(failure => failure.input)]
        .filter(Boolean)
        .join('\n'),
      importFailures: [],
    }))
  }

  async function handleExport(format: 'opml' | 'csv') {
    if (isTopics) {
      dispatch({ exportingTopics: true })
      try {
        const url = exportTopics()
        await preflightExport(url)
        triggerDownload(url)
        onSuccess(t('extracted.actions.topicsExported_c3d0b1b6'))
      } catch (err) {
        onError(err, { fallback: t('extracted.actions.failedToExportTopics_cbed1fa2') })
      } finally {
        dispatch({ exportingTopics: false })
      }
    } else {
      dispatch({ exportingFeeds: true })
      try {
        const url = exportRssFeeds(selectedType === 'all' ? undefined : selectedType, format)
        await preflightExport(url)
        triggerDownload(url)
        onSuccess(t('extracted.actions.rssFeedsExported_f73d15bb'))
      } catch (err) {
        onError(err, { fallback: t('extracted.actions.failedToExportRssFeeds_3b231ae4') })
      } finally {
        dispatch({ exportingFeeds: false })
      }
    }
  }

  async function handleImport() {
    const items = state.rssFeedUrls.split('\n').flatMap(u => (u.trim() ? [u.trim()] : []))
    if (items.length === 0) {
      toast.error(
        isTopics
          ? t('extracted.actions.enterAtLeastOneTopicName_ae0d999c')
          : t('extracted.actions.enterAtLeastOneUrl_4c83343e'),
      )
      return
    }
    dispatch({ importingFeeds: true, importProgress: null, importFailures: [] })
    try {
      if (isTopics) {
        const { results } = await importTopics({ names: items })
        const { message, unfinished } = summarizeTopicImport(t, results)
        dispatch({ rssFeedUrls: unfinished.join('\n'), importingFeeds: false })
        if (unfinished.length > 0) toast.error(message)
        else onSuccess(message)
      } else {
        const data = await importRssFeeds({ urls: items, should_follow_imported_feeds: true })
        dispatch({ rssFeedUrls: '' })
        await startImportStream(data.import.id, data.import.total_rows)
      }
    } catch (err) {
      onError(err, {
        fallback: isTopics
          ? t('extracted.actions.failedToImportTopics_0103ae39')
          : t('extracted.actions.failedToImportRssFeeds_c4aade9e'),
      })
      dispatch({ importingFeeds: false })
    }
  }

  async function handleImportFile(file: File) {
    const isCsv = file.name.toLowerCase().endsWith('.csv')
    dispatch({ importingFeeds: true, importProgress: null, importFailures: [] })
    try {
      // The server enforces the configured limit; this only keeps a huge file from being buffered.
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        toast.error(t('extracted.actions.fileIsTooLargeToImport_eda9c7d0'))
        dispatch({ importingFeeds: false })
        return
      }
      const contents = await file.text()
      const body = isCsv
        ? { csv: contents, should_follow_imported_feeds: true as const }
        : { opml: contents, should_follow_imported_feeds: true as const }
      const data = await importRssFeeds(body)
      await startImportStream(data.import.id, data.import.total_rows)
    } catch (err) {
      onError(err, {
        fallback: t('extracted.actions.failedToImportFormat_3ffe55e9', {
          format: isCsv ? 'CSV' : 'OPML',
        }),
        displayMessageByCode: {
          IMPORT_FILE_HAS_NO_FEEDS: t('shared.importResult.noFeedsInFile'),
        },
      })
      dispatch({ importingFeeds: false })
    }
  }

  return { handleExport, handleImport, handleImportFile, handlePutBack }
}

function triggerDownload(url: string): void {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.click()
}
