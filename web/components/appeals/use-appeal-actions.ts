'use client'

import { useEffect, useEffectEvent, useRef, type Dispatch } from 'react'
import { ApiError } from '@vouchington/api-client'
import onError from '@/lib/on-error/on-error'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import {
  approveAppeal,
  sendAppealResolution,
  updateAppealDraft,
  resolveAppeal,
  enqueueAppealAIDraftRerun,
  reconcileAppealAIDraft,
  getModerationAppealClient,
  getAuthoritativeModerationAppealClient,
  AppealDraftReconciliationTimeoutError,
} from '@/lib/api/client/appeals'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ModerationAppeal, ModerationAppealAction } from '@/types/appeals'
import { appealsClientReducer } from './appeals-client-state'

type State = ReturnType<typeof appealsClientReducer>
type Action = Parameters<typeof appealsClientReducer>[1]

/** Staff actions on one appeal; each returns the full appeal and replaces the row's override. */
export function useAppealActions(state: State, dispatch: Dispatch<Action>) {
  const t = useTranslations()
  const { loadingIds, runWithLoadingId } = useLoadingIds()
  const rerunEnqueuesRef = useRef(new Map<string, ReturnType<typeof enqueueAppealAIDraftRerun>>())
  const detail = useRef<AbortController | null>(null)
  const selection = useRef(0)
  const openerRef = useRef<HTMLElement | null>(null)
  function handleDialogCloseAutoFocus(event: Event) {
    const opener = openerRef.current
    openerRef.current = null
    if (!opener?.isConnected || (opener instanceof HTMLButtonElement && opener.disabled)) {
      return
    }
    event.preventDefault()
    opener.focus({ preventScroll: true })
  }
  async function run(
    id: string,
    tag: string,
    fallback: string,
    action: () => Promise<{ appeal: ModerationAppeal }>,
  ) {
    await runWithLoadingId(id, async () => {
      try {
        dispatch({ type: 'update_appeal', appeal: (await action()).appeal })
      } catch (err) {
        onError(err, { fallback, tags: { form: tag } })
      }
    })
  }
  async function handleOpen(id: string) {
    const request = ++selection.current
    // Capture before runWithLoadingId disables the focused button and the browser moves focus to body.
    openerRef.current =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null
    await runWithLoadingId(id, async () => {
      try {
        const appeal = await getModerationAppealClient(id)
        if (request === selection.current) dispatch({ type: 'open_appeal', appeal })
      } catch (err) {
        if (request !== selection.current) return
        onError(err, {
          fallback: t('extracted.appeals.appealsClient.failedToLoad_9cbf78a2'),
          tags: { form: 'appeal-open' },
        })
      }
    })
  }
  async function refreshResponse(id: string) {
    try {
      dispatch({
        type: 'replace_response',
        appeal: await getAuthoritativeModerationAppealClient(id),
      })
    } catch (err) {
      dispatch({ type: 'refresh_failed', id })
      throw err
    }
  }
  const handleApprove = (id: string, reviewed: string) =>
    run(
      id,
      'appeal-approve',
      t('extracted.appeals.appealsClient.failedToApproveAppeal_b5452349'),
      async () => {
        try {
          return await approveAppeal(id, reviewed)
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) await refreshResponse(id)
          throw err
        }
      },
    )
  const handleSend = (id: string) =>
    run(
      id,
      'appeal-send',
      t('extracted.appeals.appealsClient.failedToSendAppealResolution_87938c2e'),
      () => sendAppealResolution(id),
    )
  const handleResolve = (id: string, action: ModerationAppealAction) =>
    run(
      id,
      'appeal-resolve',
      t('extracted.appeals.appealsClient.failedToResolveAppeal_162e0dc1'),
      () => resolveAppeal(id, action),
    )
  async function handleRerunAI(id: string) {
    const signal = detail.current?.signal
    if (!signal || signal.aborted || id !== state.openId) return
    await runWithLoadingId(id, async () => {
      try {
        const appeal = state.appealOverrides[id]
        if (!appeal) throw new Error(`Could not find appeal ${id}`)
        let enqueue = rerunEnqueuesRef.current.get(id)
        if (!enqueue) {
          enqueue = enqueueAppealAIDraftRerun(id)
          rerunEnqueuesRef.current.set(id, enqueue)
        }
        try {
          await enqueue
        } catch (err) {
          rerunEnqueuesRef.current.delete(id)
          throw err
        }
        let result: Awaited<ReturnType<typeof reconcileAppealAIDraft>>
        try {
          signal.throwIfAborted()
          result = await reconcileAppealAIDraft(appeal, signal)
          signal.throwIfAborted()
        } catch (err) {
          if (err instanceof AppealDraftReconciliationTimeoutError) {
            rerunEnqueuesRef.current.delete(id)
          }
          throw err
        }
        rerunEnqueuesRef.current.delete(id)
        dispatch({ type: 'replace_response', appeal: result.appeal })
      } catch (err) {
        if (signal.aborted) return
        onError(err, {
          fallback: t('extracted.appeals.appealsClient.failedToReRunAi_8c594308'),
          tags: { form: 'appeal-rerun' },
        })
      }
    })
  }
  // A closed detail cancels reads, but the queued rerun still replaces the local edit.
  const resumeRerun = useEffectEvent((id: string) => {
    if (rerunEnqueuesRef.current.has(id)) void handleRerunAI(id)
  })
  useEffect(() => {
    const controller = new AbortController()
    detail.current = controller
    if (state.openId) resumeRerun(state.openId)
    return () => controller.abort()
  }, [state.openId])
  async function handleSaveAndApprove(id: string) {
    const text = state.draftEdits[id]
    const reviewed = text ?? state.appealOverrides[id]?.public_response
    if (!reviewed?.trim()) return
    if (text !== undefined && text !== state.appealOverrides[id]?.public_response) {
      try {
        const { appeal } = await runWithLoadingId(id, () =>
          updateAppealDraft(id, { public_response: text }),
        )
        dispatch({ type: 'update_appeal', appeal })
      } catch (err) {
        onError(err, {
          fallback: t('extracted.appeals.appealsClient.failedToSaveDraft_350705d0'),
        })
        return
      }
    }
    await handleApprove(id, reviewed)
  }
  return {
    loadingIds,
    handleOpen,
    retryRefresh: (id: string) =>
      runWithLoadingId(id, () => refreshResponse(id)).catch((err: unknown) =>
        onError(err, { fallback: t('extracted.appeals.appealsClient.failedToLoad_9cbf78a2') }),
      ),
    handleSend,
    handleResolve,
    handleRerunAI,
    handleSaveAndApprove,
    handleDialogCloseAutoFocus,
  }
}
