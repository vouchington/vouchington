'use client'

import { useRef, useState } from 'react'
import { useAddOnce } from '@/hooks/use-add-once'
import { useRowDrafts } from '@/hooks/use-row-drafts'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import { useRowFocus } from '@vouchington/react-focus'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import {
  createMyRewardsProgramStatus,
  deleteMyRewardsProgramStatus,
  updateMyRewardsProgramStatus,
} from '@/lib/api/client'
import onError from '@/lib/on-error'
import { reportMissingEntry } from './report-missing-entry'
import { onSuccess } from '@/lib/on-error/on-success'
import { AddStatusForm } from './rewards-program-statuses-manager/add-status-form'
import { StatusList } from './rewards-program-statuses-manager/status-list'
import { mergeRewardsProgramStatusPages } from './rewards-program-statuses-manager/statuses-state'

import type { ListResponse } from '@/types/api-responses'
import type { RewardsProgramStatus } from '@/types/my'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  initialPage: ListResponse<RewardsProgramStatus>
}

export function RewardsProgramStatusesManager({ initialPage }: Props) {
  const t = useTranslations()
  const pagination = usePaginatedList(initialPage, '/api/v1/my/rewards-program-statuses', {
    limit: 25,
  })
  const [upserts, setUpserts] = useState(new Map<string, RewardsProgramStatus>())
  const [deletedIds, setDeletedIds] = useState(new Set<string>())
  const statuses = mergeRewardsProgramStatusPages(pagination.pages, upserts, deletedIds)
  const edits = useRowDrafts({ started_on: '', expires_on: '' })
  const handleCancelEdit = edits.discard
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
  const rowFocus = useRowFocus({ editingId: edits.editingId, confirmingId: confirmingDeleteId })
  const { loadingIds, runWithLoadingId } = useLoadingIds()
  const addOnce = useAddOnce(createMyRewardsProgramStatus)

  const [newStatusId, setNewStatusId] = useState<string | null>(null)
  const [newStatusLabel, setNewStatusLabel] = useState('')

  const activeMutationIds = useRef(new Set<string>())

  async function handleAdd(statusId: string) {
    if (activeMutationIds.current.has('add')) return
    activeMutationIds.current.add('add')
    try {
      await runWithLoadingId('add', async () => {
        const { rewards_program_status: status } = await addOnce({
          rewards_program_status_topic_id: statusId,
        })
        setUpserts(previous => new Map(previous).set(status.id, status))
        setDeletedIds(previous => {
          const next = new Set(previous)
          next.delete(status.id)
          return next
        })
        setNewStatusId(null)
        setNewStatusLabel('')
        onSuccess(t('extracted.my.rewardsProgramStatusesManager.statusAdded_f8b22451'))
      })
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.rewardsProgramStatusesManager.failedToAddStatus_1388f323'),
      })
    } finally {
      activeMutationIds.current.delete('add')
    }
  }

  function startEdit(status: RewardsProgramStatus) {
    edits.open(status.id, {
      started_on: status.started_on ?? '',
      expires_on: status.expires_on ?? '',
    })
  }

  async function handleSave(id: string) {
    if (activeMutationIds.current.has(id)) return
    const original = statuses.find(s => s.id === id)
    const payload: Record<string, string | null> = {}
    if (!original || (edits.draft.started_on || null) !== original.started_on)
      payload.started_on = edits.draft.started_on || null
    if (!original || (edits.draft.expires_on || null) !== original.expires_on)
      payload.expires_on = edits.draft.expires_on || null
    if (Object.keys(payload).length === 0) {
      edits.discard(id)
      return
    }
    const effectiveSince = 'started_on' in payload ? payload.started_on : original?.started_on
    const effectiveUntil = 'expires_on' in payload ? payload.expires_on : original?.expires_on
    if (effectiveSince && effectiveUntil && effectiveSince > effectiveUntil) {
      onError(new Error('Since must be before until'), {
        fallback: t('extracted.my.rewardsProgramStatusesManager.sinceMustBeBeforeUntil_a4745364'),
        skipSentry: true,
      })
      return
    }
    try {
      activeMutationIds.current.add(id)
      await runWithLoadingId(id, async () => {
        const { rewards_program_status: updated } = await updateMyRewardsProgramStatus(id, payload)
        setUpserts(previous => new Map(previous).set(id, updated))
        edits.discard(id)
        onSuccess(t('extracted.my.rewardsProgramStatusesManager.statusUpdated_b8220be6'))
      })
    } catch (err) {
      if (reportMissingEntry(err, t)) return
      onError(err, {
        fallback: t('extracted.my.rewardsProgramStatusesManager.failedToUpdateStatus_9e93be01'),
      })
    } finally {
      activeMutationIds.current.delete(id)
    }
  }

  async function handleDelete(id: string) {
    if (activeMutationIds.current.has(id)) return
    activeMutationIds.current.add(id)
    const status = statuses.find(candidate => candidate.id === id)
    setDeletedIds(previous => new Set(previous).add(id))
    try {
      await runWithLoadingId(id, async () => {
        await deleteMyRewardsProgramStatus(id)
        edits.discard(id)
        setUpserts(previous => {
          const next = new Map(previous)
          next.delete(id)
          return next
        })
        onSuccess(t('extracted.my.rewardsProgramStatusesManager.statusRemoved_ce6378df'))
      })
    } catch (err) {
      setDeletedIds(previous => {
        const next = new Set(previous)
        next.delete(id)
        return next
      })
      if (status) setUpserts(previous => new Map(previous).set(id, status))
      onError(err, {
        fallback: t('extracted.my.rewardsProgramStatusesManager.failedToRemoveStatus_9bb59413'),
      })
    } finally {
      activeMutationIds.current.delete(id)
    }
  }

  const handleLoadMore = pagination.loadMore
  return (
    <div
      ref={rowFocus}
      className='space-y-4'
      data-pw='rewards-program-statuses-manager'
    >
      <InfiniteScroll
        itemCount={statuses.length}
        hasNextPage={pagination.hasNextPage}
        endCursor={pagination.endCursor}
        onLoadMore={handleLoadMore}
        loadingMore={pagination.loadingMore}
        fetchError={pagination.fetchError}
        clearError={pagination.clearError}
        resetKey={pagination.resetKey}
      >
        <StatusList
          confirmingDeleteId={confirmingDeleteId}
          editForm={edits.draft}
          editingId={edits.editingId}
          loadingIds={loadingIds}
          statuses={statuses}
          onDelete={handleDelete}
          onSave={handleSave}
          onStartEdit={startEdit}
          setConfirmingDeleteId={setConfirmingDeleteId}
          setEditForm={edits.setDraft}
          onCancelEdit={handleCancelEdit}
        />
      </InfiniteScroll>

      <AddStatusForm
        loading={loadingIds.has('add')}
        newStatusId={newStatusId}
        newStatusLabel={newStatusLabel}
        onAdd={handleAdd}
        setNewStatusId={setNewStatusId}
        setNewStatusLabel={setNewStatusLabel}
      />
    </div>
  )
}
