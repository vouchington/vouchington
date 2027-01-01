'use client'

import type { Dispatch } from 'react'
import { ApiError } from '@vouchington/api-client'
import type { useLoadingIds } from '@/hooks/use-loading-ids'
import {
  approveAppeal,
  getAuthoritativeModerationAppealClient,
  updateAppealDraft,
} from '@/lib/api/client/appeals'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error/on-error'
import type { appealsClientReducer } from './appeals-client-state'

export function useAppealApproval(
  state: ReturnType<typeof appealsClientReducer>,
  dispatch: Dispatch<Parameters<typeof appealsClientReducer>[1]>,
  runWithLoadingId: ReturnType<typeof useLoadingIds>['runWithLoadingId'],
) {
  const t = useTranslations()
  async function refreshResponse(id: string) {
    try {
      dispatch({
        type: 'replace_response',
        appeal: await getAuthoritativeModerationAppealClient(id),
      })
    } catch (err) {
      dispatch({ type: 'refresh_failed', id })
      onError(err, { fallback: t('extracted.appeals.appealsClient.failedToLoad_9cbf78a2') })
    }
  }

  async function handleSaveAndApprove(id: string) {
    const loaded = state.appealOverrides[id]?.public_response
    const reviewed = state.draftEdits[id] ?? loaded
    if (!reviewed?.trim() || state.staleIds.includes(id)) return
    await runWithLoadingId(id, async () => {
      if (reviewed !== loaded) {
        try {
          const { appeal } = await updateAppealDraft(id, { public_response: reviewed })
          dispatch({ type: 'update_appeal', appeal })
        } catch (err) {
          onError(err, {
            fallback: t('extracted.appeals.appealsClient.failedToSaveDraft_350705d0'),
          })
          return
        }
      }
      try {
        const { appeal } = await approveAppeal(id, reviewed)
        dispatch({ type: 'update_appeal', appeal })
      } catch (err) {
        onError(err, {
          fallback: t('extracted.appeals.appealsClient.failedToApproveAppeal_b5452349'),
          tags: { form: 'appeal-approve' },
        })
        if (err instanceof ApiError && err.status === 409) await refreshResponse(id)
      }
    })
  }

  return {
    handleSaveAndApprove,
    retryRefresh: (id: string) => runWithLoadingId(id, () => refreshResponse(id)),
  }
}
