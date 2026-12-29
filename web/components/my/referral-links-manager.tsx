'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import {
  updateReferralLink,
  deleteReferralLink,
  activateReferralLink,
  deactivateReferralLink,
  unfurlReferralLink,
  getMyReferralLinksClient,
} from '@/lib/api/client/referral-links'
import onError, { onSuccess } from '@/lib/on-error'
import { useRowFocus } from '@vouchington/react-focus'
import { reportMissingEntry } from './report-missing-entry'
import { useRowDrafts } from '@/hooks/use-row-drafts'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import type { UserReferralLinkWithDetails, PageInfo } from '@/types/api-responses'
import { topicHref } from '@/lib/links/entity-href'
import { groupByProgram, isActive, listedLinks } from './referral-links-manager-utils'
import { AddReferralLink } from './referral-links-manager/add-referral-link'
import { ReferralLinkGroups } from './referral-links-manager/referral-link-groups'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  initialLinks: UserReferralLinkWithDetails[]
  initialPageInfo: PageInfo | null
  hasPlusTier: boolean
}

export function ReferralLinksManager({ initialLinks, initialPageInfo, hasPlusTier }: Props) {
  const t = useTranslations()
  const { push } = useRouter()
  const initialPage = useMemo(
    () => ({
      results: initialLinks,
      page_info: initialPageInfo ?? {
        has_next_page: false,
        start_cursor: null,
        end_cursor: null,
      },
    }),
    [initialLinks, initialPageInfo],
  )
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    usePaginatedList(
      initialPage,
      '/api/v1/my/referral-links',
      {},
      {
        loadPage: getMyReferralLinksClient,
      },
    )
  const [linkOverrides, setLinkOverrides] = useState<Record<string, UserReferralLinkWithDetails>>(
    {},
  )
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set())
  const edits = useRowDrafts({ label: '' })
  const handleCancelEdit = edits.discard
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
  const rowFocus = useRowFocus({ editingId: edits.editingId, confirmingId: confirmingDeleteId })
  const { loadingIds, runWithLoadingId } = useLoadingIds()

  const groups = groupByProgram(listedLinks(pages, linkOverrides, deletedIds))

  function applyChanges(
    link: UserReferralLinkWithDetails,
    changes: Partial<UserReferralLinkWithDetails>,
  ) {
    setLinkOverrides(prev => ({ ...prev, [link.id]: { ...(prev[link.id] ?? link), ...changes } }))
  }

  async function handleSaveLabel(link: UserReferralLinkWithDetails) {
    const newLabel = edits.draft.label.trim() || null
    try {
      await runWithLoadingId(`edit-${link.id}`, async () => {
        await updateReferralLink(link.id, { label: newLabel })
        applyChanges(link, { label: newLabel })
        edits.discard(link.id)
        toast.success(t('extracted.my.referralLinksManager.labelUpdated_1e4f4b5d'))
      })
    } catch (err) {
      if (reportMissingEntry(err, t)) return
      onError(err, {
        fallback: t('extracted.my.referralLinksManager.failedToUpdateLabel_cee33cf4'),
      })
    }
  }

  async function handleToggleActive(link: UserReferralLinkWithDetails) {
    const wasActive = isActive(link)
    try {
      await runWithLoadingId(`toggle-${link.id}`, async () => {
        const res = wasActive
          ? await deactivateReferralLink(link.id)
          : await activateReferralLink(link.id)
        applyChanges(link, {
          activated_at: res.referral_link.activated_at,
          deactivated_at: res.referral_link.deactivated_at,
        })
        toast.success(
          wasActive
            ? t('extracted.my.referralLinksManager.linkDeactivated_e2a08224')
            : t('extracted.my.referralLinksManager.linkActivated_25b23bff'),
        )
      })
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.referralLinksManager.failedToUpdateLink_9a4cc50c'),
      })
    }
  }

  async function handleUnfurl(link: UserReferralLinkWithDetails) {
    try {
      await runWithLoadingId(`unfurl-${link.id}`, async () => {
        const res = await unfurlReferralLink(link.id)
        applyChanges(link, {
          unfurl_requested_at: res.referral_link.unfurl_requested_at,
          unfurl_completed_at: res.referral_link.unfurl_completed_at,
          unfurl_failed_at: res.referral_link.unfurl_failed_at,
          unfurl_last_error: res.referral_link.unfurl_last_error,
        })
        onSuccess(t('extracted.my.referralLinksManager.unfurlRequestedPerCardLinksWill_f4bc1558'))
      })
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.referralLinksManager.failedToRequestUnfurl_9e86096e'),
      })
    }
  }

  async function handleDelete(id: string) {
    try {
      await runWithLoadingId(`delete-${id}`, async () => {
        await deleteReferralLink(id)
        edits.discard(id)
        setDeletedIds(prev => new Set(prev).add(id))
        setConfirmingDeleteId(current => (current === id ? null : current))
        toast.success(t('extracted.my.referralLinksManager.referralLinkRemoved_89f3e010'))
      })
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.referralLinksManager.failedToRemoveLink_dadf1223'),
      })
    }
  }

  const list = (
    <ReferralLinkGroups
      confirmingDeleteId={confirmingDeleteId}
      editLabel={edits.draft.label}
      editingId={edits.editingId}
      groups={groups}
      hasPlusTier={hasPlusTier}
      loadingIds={loadingIds}
      onDelete={handleDelete}
      onSaveLabel={handleSaveLabel}
      onToggleActive={handleToggleActive}
      onUnfurl={handleUnfurl}
      setConfirmingDeleteId={setConfirmingDeleteId}
      setEditLabel={label => edits.setDraft({ label })}
      onStartEdit={link => edits.open(link.id, { label: link.label ?? '' })}
      onCancelEdit={handleCancelEdit}
    />
  )

  return (
    <div
      ref={rowFocus}
      className='space-y-4'
    >
      <InfiniteScroll
        hasNextPage={hasNextPage}
        endCursor={endCursor}
        onLoadMore={loadMore}
        loadingMore={loadingMore}
        fetchError={fetchError}
        clearError={clearError}
        resetKey={resetKey}
        itemCount={groups.length}
        emptyState={list}
      >
        {list}
      </InfiniteScroll>

      <AddReferralLink
        onSelectProgram={id => {
          push(topicHref({ topic_type: 'referral_program', id }, 'referral-links'))
        }}
      />
    </div>
  )
}
