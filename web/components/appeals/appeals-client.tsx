'use client'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useReducer } from 'react'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { listModerationAppealsClient } from '@/lib/api/client/appeals'
import { AppealsTable } from './appeals-table'
import { AppealDetailDialog } from './appeal-detail-dialog'
import {
  appealsClientReducer,
  initialAppealsClientState,
  withAppealOverrides,
} from './appeals-client-state'
import { useAppealActions } from './use-appeal-actions'
import type {
  ModerationAppeal,
  ModerationAppealSummary,
  ModerationAppealViewerRole,
} from '@/types/appeals'
import { useTranslations } from '@/lib/i18n/use-translations'
interface AppealsData {
  appeals: ModerationAppealSummary[]
  page_info: { has_next_page: boolean; end_cursor: string | null }
}
interface AppealsClientProps {
  viewerTier: 'staff' | 'member'
  viewerRole?: ModerationAppealViewerRole
  data: AppealsData
  statusFilter?: string
  mine?: boolean
}
function canEditResponse(appeal: ModerationAppeal) {
  return appeal.status === 'pending' && !appeal.approved_at && !appeal.sent_at
}

const uniqueAppeals = (appeals: ModerationAppealSummary[]): ModerationAppealSummary[] => [
  ...new Map(appeals.map(appeal => [appeal.id, appeal])).values(),
]

export function AppealsClient({
  viewerTier,
  viewerRole = 'member',
  data,
  statusFilter,
  mine = false,
}: AppealsClientProps) {
  const t = useTranslations()
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    usePaginatedList(
      data,
      '/api/v1/appeals',
      { status: statusFilter, mine },
      {
        loadPage: after =>
          listModerationAppealsClient({ after, status: statusFilter, mine: mine || undefined }),
      },
    )
  const [state, dispatch] = useReducer(appealsClientReducer, initialAppealsClientState)
  const actions = useAppealActions(state, dispatch)
  const appeals = withAppealOverrides(
    uniqueAppeals(pages.flatMap(page => page.appeals)),
    state.appealOverrides,
  )
  const open = state.openId ? state.appealOverrides[state.openId] : undefined

  const list = (
    <AppealsTable
      viewerTier={viewerTier}
      appeals={appeals}
      loadingIds={actions.loadingIds}
      onOpen={actions.handleOpen}
    />
  )

  return (
    <div
      className='space-y-4'
      data-pw='appeals-list'
    >
      <UnsavedChangesGuard
        dirty={Object.entries(state.draftEdits).some(([id, text]) => {
          const appeal = state.appealOverrides[id]
          return appeal && canEditResponse(appeal) && text !== '' && text !== appeal.public_response
        })}
      />
      <p className='text-sm text-muted-foreground'>
        {t('shared.countLabel.format', { count: appeals.length, unit: 'appeal' })}
      </p>
      <InfiniteScroll
        hasNextPage={hasNextPage}
        endCursor={endCursor}
        onLoadMore={loadMore}
        loadingMore={loadingMore}
        fetchError={fetchError}
        clearError={clearError}
        resetKey={resetKey}
        itemCount={appeals.length}
        emptyState={list}
      >
        {list}
      </InfiniteScroll>
      {viewerTier === 'staff' ? (
        <AppealDetailDialog
          appeal={
            open && canEditResponse(open)
              ? { ...open, public_response: state.draftEdits[open.id] ?? open.public_response }
              : (open ?? null)
          }
          onClose={() => dispatch({ type: 'close_appeal' })}
          onCloseAutoFocus={actions.handleDialogCloseAutoFocus}
          retryRefresh={
            open && state.staleIds.includes(open.id)
              ? () => actions.retryRefresh(open.id)
              : undefined
          }
          viewerRole={viewerRole}
          disabled={Boolean(open && actions.loadingIds.has(open.id))}
          onEdit={(id, text) => dispatch({ type: 'edit_draft', id, text })}
          onApprove={actions.handleSaveAndApprove}
          onSend={actions.handleSend}
          onRerunAI={actions.handleRerunAI}
          onResolve={actions.handleResolve}
        />
      ) : null}
    </div>
  )
}
