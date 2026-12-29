/* oxlint-disable react-doctor/prefer-useReducer -- adding a valuation writes the saved row and clears four draft fields in one success path */
'use client'

import { useRef, useState } from 'react'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useRowDrafts } from '@/hooks/use-row-drafts'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import { useRowFocus } from '@vouchington/react-focus'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import {
  createMyRewardsProgramPointValuation,
  updateMyRewardsProgramPointValuation,
} from '@/lib/api/client'
import onError from '@/lib/on-error'
import { reportMissingEntry } from './report-missing-entry'
import { onSuccess } from '@/lib/on-error/on-success'
import { AddValuationForm } from './point-valuations-manager/add-valuation-form'
import { deletePointValuationWithMutationGuard } from './point-valuations-manager/delete-point-valuation'
import {
  emptyPointValuationEditForm,
  hasTypedValuationDraft,
  pointValuationEditForm,
  pointValuationUpdatePayload,
  parsePointValuationInput,
} from './point-valuations-manager/edit-form'
import { ValuationList } from './point-valuations-manager/valuation-list'
import { mergePointValuationPages } from './point-valuations-manager/valuations-state'
import type { ListResponse } from '@/types/api-responses'
import type { PointValuation } from '@/types/my'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { CurrencyCode, ScaledMoney } from '@ts-shared/money'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'

export function PointValuationsManager({
  initialData,
}: {
  initialData: ListResponse<PointValuation>
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const pagination = usePaginatedList(initialData, '/api/v1/my/rewards-program-point-valuations', {
    limit: 25,
  })
  const handleLoadMore = pagination.loadMore
  const [upserts, setUpserts] = useState(new Map<string, PointValuation>())
  const [deletedIds, setDeletedIds] = useState(new Set<string>())
  const valuations = mergePointValuationPages(pagination.pages, upserts, deletedIds)
  const edits = useRowDrafts(emptyPointValuationEditForm)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
  const rowFocus = useRowFocus({ editingId: edits.editingId, confirmingId: confirmingDeleteId })
  const { loadingIds, runWithLoadingId } = useLoadingIds()
  const activeMutationsRef = useRef(new Set<string>())
  const [newProgramId, setNewProgramId] = useState<string | null>(null)
  const [newProgramLabel, setNewProgramLabel] = useState('')
  const [newValuePerPoint, setNewValuePerPoint] = useState('')
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>('usd')
  const [newNote, setNewNote] = useState('')
  async function handleAdd() {
    if (activeMutationsRef.current.has('add')) return
    if (!newProgramId) {
      onError(new Error('Please select a rewards program'), {
        fallback: t('extracted.my.pointValuationsManager.pleaseSelectARewardsProgram_99889f49'),
        skipSentry: true,
      })
      return
    }
    let valuePerPoint: ScaledMoney
    try {
      valuePerPoint = parsePointValuationInput(newValuePerPoint, newCurrency, uiLocale)
    } catch {
      onError(new Error('Please enter a valid value per point'), {
        fallback: t('extracted.my.pointValuationsManager.pleaseEnterAValidValuePerPoint_67b38bc3'),
        skipSentry: true,
      })
      return
    }
    try {
      activeMutationsRef.current.add('add')
      await runWithLoadingId('add', async () => {
        const { point_valuation: valuation } = await createMyRewardsProgramPointValuation({
          rewards_program_id: newProgramId,
          value_per_point: valuePerPoint,
          note: newNote || undefined,
        })
        setUpserts(prev => new Map(prev).set(valuation.id, valuation))
        setNewProgramId(null)
        setNewProgramLabel('')
        setNewValuePerPoint('')
        setNewNote('')
        onSuccess(t('extracted.my.pointValuationsManager.pointValuationAdded_e529b3a3'))
      })
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.pointValuationsManager.failedToAddPointValuation_f5379775'),
      })
    } finally {
      activeMutationsRef.current.delete('add')
    }
  }
  async function handleSave(id: string) {
    if (activeMutationsRef.current.has(id)) return
    let valuePerPoint: ScaledMoney
    try {
      valuePerPoint = parsePointValuationInput(
        edits.draft.value_per_point,
        edits.draft.currency,
        uiLocale,
      )
    } catch {
      onError(new Error('Please enter a valid value per point'), {
        fallback: t('extracted.my.pointValuationsManager.pleaseEnterAValidValuePerPoint_67b38bc3'),
        skipSentry: true,
      })
      return
    }
    const original = valuations.find(v => v.id === id)
    const payload = pointValuationUpdatePayload(original, valuePerPoint, edits.draft.note || null)
    if (Object.keys(payload).length === 0) {
      edits.discard(id)
      return
    }
    try {
      activeMutationsRef.current.add(id)
      await runWithLoadingId(id, async () => {
        const { point_valuation: updated } = await updateMyRewardsProgramPointValuation(id, payload)
        setUpserts(prev => new Map(prev).set(id, updated))
        edits.discard(id)
        onSuccess(t('extracted.my.pointValuationsManager.pointValuationUpdated_fd959a9b'))
      })
    } catch (err) {
      if (reportMissingEntry(err, t)) return
      onError(err, {
        fallback: t('extracted.my.pointValuationsManager.failedToUpdatePointValuation_2a4e566a'),
      })
    } finally {
      activeMutationsRef.current.delete(id)
    }
  }
  const handleCancelEdit = edits.discard
  async function handleDelete(id: string) {
    await deletePointValuationWithMutationGuard({
      activeIds: activeMutationsRef.current,
      id,
      runWithLoadingId,
      setDeletedIds,
      setUpserts,
      translate: t,
      valuations,
    })
  }
  return (
    <div
      ref={rowFocus}
      className='space-y-4'
      data-pw='point-valuations-manager'
    >
      <InfiniteScroll
        itemCount={valuations.length}
        hasNextPage={pagination.hasNextPage}
        endCursor={pagination.endCursor}
        onLoadMore={handleLoadMore}
        loadingMore={pagination.loadingMore}
        fetchError={pagination.fetchError}
        clearError={pagination.clearError}
        resetKey={pagination.resetKey}
      >
        <ValuationList
          confirmingDeleteId={confirmingDeleteId}
          editForm={edits.draft}
          editingId={edits.editingId}
          loadingIds={loadingIds}
          valuations={valuations}
          onDelete={handleDelete}
          onSave={handleSave}
          onStartEdit={row => edits.open(row.id, pointValuationEditForm(row, uiLocale))}
          setConfirmingDeleteId={setConfirmingDeleteId}
          setEditForm={edits.setDraft}
          onCancelEdit={handleCancelEdit}
        />
      </InfiniteScroll>
      <UnsavedChangesGuard dirty={hasTypedValuationDraft(edits.some, valuations, uiLocale)} />
      <AddValuationForm
        loading={loadingIds.has('add')}
        newValuePerPoint={newValuePerPoint}
        newCurrency={newCurrency}
        newNote={newNote}
        newProgramId={newProgramId}
        newProgramLabel={newProgramLabel}
        onAdd={handleAdd}
        setNewValuePerPoint={setNewValuePerPoint}
        setNewCurrency={setNewCurrency}
        setNewNote={setNewNote}
        setNewProgramId={setNewProgramId}
        setNewProgramLabel={setNewProgramLabel}
      />
    </div>
  )
}
