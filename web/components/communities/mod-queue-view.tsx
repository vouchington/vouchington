'use client'

import {
  BulkActionToolbar,
  type ModerationBulkAction,
} from '@/components/moderation/bulk-action-toolbar'
import { ExposureCooldownGate } from '@/components/moderation/exposure-cooldown-gate'
import { useExposureCooldown } from '@/components/moderation/use-exposure-cooldown'
import { KeyboardShortcutsDialog } from '@/components/keyboard-shortcuts-dialog'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import {
  MODERATOR_REASON_MAX_LENGTH,
  STAFF_PRIVATE_NOTE_MAX_LENGTH,
} from '@/lib/api/client/community-post-decisions'
import { MODERATION_QUEUE_SHORTCUTS } from '@/lib/moderation-queue-shortcuts'
import { useTranslations } from '@/lib/i18n/use-translations'
import {
  bulkSelectionIncludesComment,
  bulkSelectionIncludesPublishedContent,
  getBulkReasonAuthorVisibility,
} from './mod-queue-bulk-eligibility'
import { ModQueueTabs } from './mod-queue-tabs'
import type { ModQueueTab } from './mod-queue-state'
import { pageHasContinuation } from '@vouchington/api-client'
import type { ModQueueData } from './use-mod-queue-data'
import type { ModQueueItemActions } from './use-mod-queue-item-actions'
import type { ModQueueSelection } from './use-mod-queue-selection'

export function ModQueueView({
  actions,
  activeKey,
  activeTab,
  canRemoveReportedComments = true,
  communitySlug,
  currentUserId,
  onActiveChange,
  onBulkConfirm,
  onShortcutsOpenChange,
  onTabChange,
  queue,
  selection,
  shortcutsOpen,
}: {
  actions: ModQueueItemActions
  activeKey: string | null
  activeTab: ModQueueTab
  canRemoveReportedComments?: boolean
  communitySlug: string
  currentUserId: string | null
  onActiveChange: (key: string) => void
  onBulkConfirm: (action: ModerationBulkAction) => void
  onShortcutsOpenChange: (open: boolean) => void
  onTabChange: (value: string) => void
  queue: ModQueueData
  selection: ModQueueSelection
  shortcutsOpen: boolean
}) {
  const t = useTranslations()
  const cooldown = useExposureCooldown()
  const {
    bulkAction,
    bulkMessage,
    bulkReason,
    mutationsDisabled,
    selectedKeys,
    setBulkAction,
    setBulkMessage,
    setBulkReason,
    setSelectedKeys,
  } = selection

  if (
    queue.posts.length === 0 &&
    queue.reports.length === 0 &&
    !queue.fetchError &&
    !queue.reportPagination.fetchError &&
    !pageHasContinuation({ has_next_page: queue.hasNextPage, end_cursor: queue.endCursor }) &&
    !pageHasContinuation({
      has_next_page: queue.reportPagination.hasNextPage,
      end_cursor: queue.reportPagination.endCursor,
    })
  ) {
    return (
      <div
        className='rounded-md border bg-card p-4 text-center'
        data-pw='mod-queue-empty'
        data-moderation-queue-end
        tabIndex={-1}
      >
        <p className='text-muted-foreground'>
          {t('extracted.communities.modQueue.noPostsOrReportsPendingReview_2f0c01ac')}
        </p>
      </div>
    )
  }

  const reportsTab = activeTab === 'reports'
  const reportItemCount = reportsTab
    ? queue.pendingReports.length
    : queue.escalatedReports.length + queue.escalatedPosts.length

  return (
    <ExposureCooldownGate cooldown={cooldown}>
      <div className='space-y-4'>
        {queue.state.error && (
          <div className='rounded-md bg-destructive/10 p-3 text-sm text-destructive'>
            {queue.state.error}
          </div>
        )}
        <BulkActionToolbar
          action={bulkAction}
          authorVisibility={
            queue.isStaff
              ? 'none'
              : getBulkReasonAuthorVisibility(queue.posts, queue.reports, selectedKeys)
          }
          commentsDropPrivateNote={
            queue.isStaff &&
            canRemoveReportedComments &&
            bulkSelectionIncludesComment(queue.reports, selectedKeys)
          }
          disabled={mutationsDisabled}
          message={bulkMessage}
          publishedContentDropsReason={
            !queue.isStaff && bulkSelectionIncludesPublishedContent(queue.reports, selectedKeys)
          }
          onActionChange={setBulkAction}
          onClearSelection={() => {
            setSelectedKeys(new Set())
            setBulkAction(null)
            setBulkMessage(null)
            queue.dispatch({ type: 'error-cleared' })
          }}
          onConfirm={onBulkConfirm}
          onRemoveReasonChange={setBulkReason}
          privateNoteMaxLength={queue.isStaff ? STAFF_PRIVATE_NOTE_MAX_LENGTH : undefined}
          reasonMaxLength={MODERATOR_REASON_MAX_LENGTH}
          removeReason={bulkReason}
          selectedCount={selectedKeys.size}
          showRemoveReason
        />
        <ModQueueTabs
          actions={actions}
          activeKey={activeKey}
          activeTab={activeTab}
          canRemoveReportedComments={canRemoveReportedComments}
          communitySlug={communitySlug}
          currentUserId={currentUserId}
          onActiveChange={onActiveChange}
          onTabChange={onTabChange}
          queue={queue}
          selection={selection}
        />
        {activeTab !== 'posts' ? (
          <InfiniteScroll
            hasNextPage={queue.reportPagination.hasNextPage}
            endCursor={queue.reportPagination.endCursor}
            onLoadMore={queue.handleLoadMoreReports}
            loadingMore={queue.reportPagination.loadingMore}
            fetchError={queue.reportPagination.fetchError}
            clearError={queue.reportPagination.clearError}
            resetKey={queue.reportPagination.resetKey}
            itemCount={reportItemCount}
            emptyState={
              reportsTab ? (
                <p
                  className='py-6 text-center text-sm text-muted-foreground'
                  data-pw='mod-queue-reports-empty'
                >
                  {t('extracted.communities.modQueue.noPendingReports_36379210')}
                </p>
              ) : (
                <p
                  className='py-6 text-center text-sm text-muted-foreground'
                  data-pw='mod-queue-escalated-empty'
                >
                  {t('extracted.communities.modQueue.noEscalatedItems_3305d869')}
                </p>
              )
            }
          >
            {null}
          </InfiniteScroll>
        ) : null}
      </div>
      <KeyboardShortcutsDialog
        description={t(
          'extracted.communities.modQueue.shortcutsForTheActiveModerationQueue_d1e2ea56',
        )}
        open={shortcutsOpen}
        onOpenChange={onShortcutsOpenChange}
        shortcuts={MODERATION_QUEUE_SHORTCUTS}
        title={t('extracted.communities.modQueue.moderationShortcuts_47c378cf')}
        viewAllLink={false}
      />
    </ExposureCooldownGate>
  )
}
