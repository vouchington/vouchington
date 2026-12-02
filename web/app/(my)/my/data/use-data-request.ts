'use client'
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

function getInitialError(initialRequest: DataRequest | null, initialLoadError: boolean) {
  if (initialLoadError) return 'Failed to load export status. Please refresh.'
  return initialRequest?.status === 'failed' ? 'Your data export failed. Please try again.' : null
}

export function useDataRequest({
  userId,
  initialRequest,
  initialLoadError = false,
}: UseDataRequestOptions) {
  const router = useRouter()
  const [request, setRequest] = useState<DataRequest | null>(initialRequest)
  const [requesting, setRequesting] = useState(false)
  const [error, setError] = useState<string | null>(() =>
    getInitialError(initialRequest, initialLoadError),
  )

  function applyRequest(data: DataRequest | null) {
    if (!data) {
      setRequest(null)
      setError(null)
      return
    }
    setRequest(data)
    setError(data.status === 'failed' ? 'Your data export failed. Please try again.' : null)
  }

  useDataRequestStream({ userId, request, applyRequest, setError })

  const handleRequest = async () => {
    setRequesting(true)
    setError(null)
    try {
      const data = await createUserDataRequest(userId)
      if (isDataRequestResponse(data)) {
        onSuccess('Data export requested')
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
      setError(
        onError(new Error(data.error ?? 'Failed to request export'), {
          fallback: data.error ?? 'Failed to request export',
          tags: { form: 'my-data-export' },
          skipSentry: true,
        }),
      )
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const data = err.data as CreateOrConflictDataRequestResponse
        if (isDataRequestResponse(data)) {
          onSuccess('Data export request already in progress')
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
          onSuccess('Data export request already in progress')
          router.refresh()
          return
        } catch {
          setError(data.error ?? 'A data export is already in progress')
          return
        }
      }
      setError(
        onError(err, {
          fallback: 'An unexpected error occurred',
          tags: { form: 'my-data-export' },
        }),
      )
    } finally {
      setRequesting(false)
    }
  }

  return { request, requesting, error, handleRequest }
}
