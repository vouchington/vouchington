'use client'

import { useRef, useState } from 'react'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import onError, { onSuccess } from '@/lib/on-error'
import { reportMissingEntry } from './report-missing-entry'
import { useAddOnce } from '@/hooks/use-add-once'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import { useRowDrafts } from '@/hooks/use-row-drafts'
import { useRowFocus } from '@vouchington/react-focus'
import { useCardRemovalPrompts } from './cards-manager/use-card-removal-prompts'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { createMyCard, deleteMyCard, updateMyCard } from '@/lib/api/client'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { AddCardForm } from './cards-manager/add-card-form'
import { CardEditFormView } from './cards-manager/card-edit-form'
import { CardDisplayRow } from './cards-manager/card-row'
import {
  buildCardUpdatePayload,
  cardToEditForm,
  EMPTY_CARD_EDIT_FORM,
  hasTypedCardDraft,
} from './cards-manager/payload'
import { mergeCardPages } from './cards-manager/cards-state'
import type { IndividualCard } from '@/types/my'
import type { ListResponse } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'

interface Props {
  initialData: ListResponse<IndividualCard>
}

export function CardsManager({ initialData }: Props) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    usePaginatedList(initialData, '/api/v1/my/cards', { limit: 25 })
  const [upserts, setUpserts] = useState(new Map<string, IndividualCard>())
  const [deletedIds, setDeletedIds] = useState(new Set<string>())
  const cards = mergeCardPages(pages, { upserts, deletedIds })
  const edits = useRowDrafts(EMPTY_CARD_EDIT_FORM)
  const removals = useCardRemovalPrompts()
  const rowFocus = useRowFocus({ editingId: edits.editingId, confirmingId: removals.confirmingId })
  const { loadingIds, runWithLoadingId } = useLoadingIds()
  const addOnce = useAddOnce(createMyCard)
  const addingRef = useRef(false)
  const [newCardId, setNewCardId] = useState<string | null>(null)
  const [newCardLabel, setNewCardLabel] = useState('')

  async function handleAdd(cardId: string) {
    if (addingRef.current || loadingIds.has('add')) return
    addingRef.current = true
    try {
      await runWithLoadingId('add', async () => {
        const { card } = await addOnce({ card_topic_id: cardId })
        setUpserts(prev => new Map(prev).set(card.id, card))
        setNewCardId(null)
        setNewCardLabel('')
        onSuccess(t('extracted.my.cardsManager.cardAdded_399e2969'))
      })
    } catch (err) {
      onError(err, { fallback: t('extracted.my.cardsManager.failedToAddCard_ba5777be') })
    } finally {
      addingRef.current = false
    }
  }

  function startEdit(card: IndividualCard) {
    edits.open(card.id, cardToEditForm(card, uiLocale))
  }

  async function handleSave(id: string) {
    const payload = buildCardUpdatePayload(
      cards.find(c => c.id === id),
      edits.draft,
      uiLocale,
      edits.retryFields(id),
    )
    if (payload === 'invalid-credit-limit') {
      onError(new Error('Credit limit must be a non-negative number'), {
        fallback: t('extracted.my.cardsManager.creditLimitMustBeANon_6b867c34'),
        skipSentry: true,
      })
      return
    }
    if (payload === null) return edits.discard(id)
    try {
      await runWithLoadingId(id, async () => {
        const { card: updated } = await edits.savePatch(id, payload, updateMyCard)
        setUpserts(prev => new Map(prev).set(id, updated))
        edits.discard(id)
        onSuccess(t('extracted.my.cardsManager.cardUpdated_59f297ef'))
      })
    } catch (err) {
      if (reportMissingEntry(err, t)) return
      onError(err, { fallback: t('extracted.my.cardsManager.failedToUpdateCard_595f6bd2') })
    }
  }

  async function handleDelete(id: string) {
    try {
      await runWithLoadingId(id, async () => {
        await deleteMyCard(id)
        setDeletedIds(prev => new Set(prev).add(id))
        setUpserts(prev => {
          const next = new Map(prev)
          next.delete(id)
          return next
        })
        edits.updateAll(prev =>
          prev.authorized_user_of_card_id === id
            ? { ...prev, authorized_user_of_card_id: '' }
            : prev,
        )
        removals.close(id)
        onSuccess(t('extracted.my.cardsManager.cardRemoved_0e75e7b8'))
      })
    } catch (err) {
      onError(err, { fallback: t('extracted.my.cardsManager.failedToRemoveCard_2774e228') })
    }
  }

  return (
    <div
      ref={rowFocus}
      className='space-y-4'
      data-pw='cards-manager'
    >
      <InfiniteScroll
        itemCount={cards.length}
        hasNextPage={hasNextPage}
        endCursor={endCursor}
        onLoadMore={loadMore}
        loadingMore={loadingMore}
        fetchError={fetchError}
        clearError={clearError}
        resetKey={resetKey}
      >
        <ul className='space-y-3'>
          {cards.map(card => (
            <li
              key={card.id}
              data-focus-row={card.id}
              onFocusCapture={() => removals.focus(card.id)}
              className='rounded-md border p-3 sm:p-4'
            >
              {edits.editingId === card.id ? (
                <CardEditFormView
                  card={card}
                  cards={cards}
                  editForm={edits.draft}
                  loading={loadingIds.has(card.id)}
                  loadingMore={loadingMore}
                  canLoadMore={hasNextPage}
                  loadMoreError={fetchError}
                  setEditForm={edits.setDraft}
                  onLoadMore={() => {
                    if (fetchError) clearError()
                    void loadMore()
                  }}
                  onSave={() => handleSave(card.id)}
                  onCancel={() => edits.discard(card.id)}
                />
              ) : (
                <CardDisplayRow
                  card={card}
                  cards={cards}
                  confirmingDelete={removals.has(card.id)}
                  loading={loadingIds.has(card.id)}
                  onEdit={() => startEdit(card)}
                  onConfirmDelete={() => {
                    void handleDelete(card.id)
                  }}
                  onCancelDelete={() => removals.close(card.id)}
                  onStartDelete={() => removals.open(card.id)}
                />
              )}
            </li>
          ))}
        </ul>
      </InfiniteScroll>
      <UnsavedChangesGuard dirty={hasTypedCardDraft(edits.some, cards, uiLocale)} />
      <AddCardForm
        newCardId={newCardId}
        newCardLabel={newCardLabel}
        loading={loadingIds.has('add')}
        onCardChange={(id, name) => {
          setNewCardId(id)
          setNewCardLabel(name)
          if (id) void handleAdd(id)
        }}
        onAdd={() => {
          if (newCardId) void handleAdd(newCardId)
        }}
      />
    </div>
  )
}
