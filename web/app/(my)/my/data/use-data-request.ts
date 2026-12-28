'use client'

import type { Translator } from '@ts-shared/ui-messages'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  createUserDataRequest,
  isDataRequestResponse,
  type CreateOrConflictDataRequestResponse,
} from '@/lib/api/client/users'
import type { DataRequest } from '@/types/api-responses'
import { ApiError } from '@vouchington/api-client'
import onError, { onSuccess } from '@/lib/on-error'
import { loadDataRequest } from './data-request-utils'
import { useDataRequestStream } from './use-data-request-stream'

interface UseDataRequestOptions {
  userId: string
  initialRequest: DataRequest | null
  initialLoadError?: boolean
}

function getInitialError(
  t: Translator,
  initialRequest: DataRequest | null,
  initialLoadError: boolean,
) {
  if (initialLoadError) return t('extracted.actions.failedToLoadExportStatusPlease_f850cc2d')
  return initialRequest?.status === 'failed'
    ? t('extracted.actions.yourDataExportFailedPleaseTry_bb265bc6')
    : null
}

export function useDataRequest({
  userId,
  initialRequest,
  initialLoadError = false,
}: UseDataRequestOptions) {
  const t = useTranslations()
  const router = useRouter()
  const [request, setRequest] = useState<DataRequest | null>(initialRequest)
  const [requesting, setRequesting] = useState(false)
  // A toast already announces a failed request; the inline copy announces every other error.
  const [errorState, setErrorState] = useState(() => ({
    error: getInitialError(t, initialRequest, initialLoadError),
    errorToasted: false,
  }))
  const { error, errorToasted } = errorState
  const setError = (message: string | null) =>
    setErrorState({ error: message, errorToasted: false })
  const setToastedError = (message: string) => setErrorState({ error: message, errorToasted: true })

  function applyRequest(data: DataRequest | null) {
    if (!data) {
      setRequest(null)
      setError(null)
      return
    }
    setRequest(data)
    setError(
      data.status === 'failed'
        ? t('extracted.actions.yourDataExportFailedPleaseTry_bb265bc6')
        : null,
    )
  }

  useDataRequestStream({ userId, request, applyRequest, setError })

  const handleRequest = async () => {
    setRequesting(true)
    setError(null)
    try {
      const data = await createUserDataRequest(userId)
      if (isDataRequestResponse(data)) {
        onSuccess(t('extracted.actions.dataExportRequested_906fe52f'))
        setRequest({
          id: data.id,
          status: data.status,
          created_at: data.created_at,
          expires_at: data.expires_at ?? null,
          download_url: null,
        })
        router.refresh()
        return
      }
      setToastedError(
        onError(new Error(data.error ?? t('extracted.actions.failedToRequestExport_9f558ca4')), {
          fallback: data.error ?? t('extracted.actions.failedToRequestExport_9f558ca4'),
          tags: { form: 'my-data-export' },
          skipSentry: true,
        }),
      )
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const data = err.data as CreateOrConflictDataRequestResponse
        if (isDataRequestResponse(data)) {
          onSuccess(t('extracted.actions.dataExportRequestAlreadyInProgress_d2c77bb0'))
          setRequest({
            id: data.id,
            status: data.status,
            created_at: data.created_at,
            expires_at: data.expires_at ?? null,
            download_url: null,
          })
          router.refresh()
          return
        }
        try {
          applyRequest(await loadDataRequest(userId))
          onSuccess(t('extracted.actions.dataExportRequestAlreadyInProgress_d2c77bb0'))
          router.refresh()
          return
        } catch {
          setError(data.error ?? t('extracted.actions.dataExportRequestAlreadyInProgress_d2c77bb0'))
          return
        }
      }
      setToastedError(
        onError(err, {
          fallback: t('extracted.data.deleteAccountDialog.anUnexpectedErrorOccurred_6615bf1c'),
          tags: { form: 'my-data-export' },
        }),
      )
    } finally {
      setRequesting(false)
    }
  }

  return { request, requesting, error, errorToasted, handleRequest }
}
