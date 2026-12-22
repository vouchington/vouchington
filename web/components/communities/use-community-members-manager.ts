'use client'

import { useState } from 'react'
import { isExpectedApiError } from '@vouchington/api-client'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useRouter } from 'next/navigation'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { banMember, removeMember, transferOwnership, updateMemberRole } from '@/lib/api/client'
import { mergePageResultsById, mergeRecords } from '@ts-shared/utils/collections'
import type {
  Community,
  CommunityMember,
  CommunityMembersResponseBody,
} from '@/types/api-responses'

export type CommunityMemberLoading = {
  userId: string
  action: 'role' | 'remove' | 'transfer' | 'ban'
} | null

export function useCommunityMembersManager({
  community,
  currentUserMembership,
  data,
}: {
  community: Community
  currentUserMembership: CommunityMember | null | undefined
  data: CommunityMembersResponseBody
}) {
  const t = useTranslations()
  function reportMemberError(err: unknown) {
    const fallback = t('extracted.api.errorHelpers.anErrorOccurredPleaseTryAgain_9c170dda')
    const message = onError(err, { fallback, display: 'inline' })
    return isExpectedApiError(err) ? message.trim() || fallback : fallback
  }

  const router = useRouter()
  const endpoint = `/api/v1/communities/${encodeURIComponent(community.slug)}/members`
  const paginated = usePaginatedList(data, endpoint, {})
  const results = mergePageResultsById(paginated.pages)
  const communityMembers = mergeRecords(paginated.pages, page => page.community_members)
  const users = mergeRecords(paginated.pages, page => page.users)
  const [loading, setLoading] = useState<CommunityMemberLoading>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string | undefined>>({})
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [transferDialogUserId, setTransferDialogUserId] = useState<string | null>(null)
  const [banDialogUserId, setBanDialogUserId] = useState<string | null>(null)
  // Membership rows removed/banned this session. router.refresh() only refreshes the first page, so
  // we hide them locally to keep accumulated infinite-scroll pages consistent until the next full
  // load. Keyed by membership row id (not user id) so a user who rejoins gets a new row that is not
  // suppressed.
  const [dismissedMembershipIds, setDismissedMembershipIds] = useState<ReadonlySet<string>>(
    new Set(),
  )
  const members = results.flatMap(result => {
    const member = communityMembers[result.id]
    return member && !member.removed_at && !dismissedMembershipIds.has(member.id) ? [member] : []
  })

  function dismissUser(userId: string) {
    const membershipId = members.find(member => member.user_id === userId)?.id
    if (!membershipId) return
    setDismissedMembershipIds(prev => new Set(prev).add(membershipId))
  }

  async function handleMakeModerator(userId: string) {
    await updateRole(userId, 'moderator')
  }

  async function handleRemoveModerator(userId: string) {
    await updateRole(userId, 'member')
  }

  async function updateRole(userId: string, role: 'member' | 'moderator') {
    setRowErrors(prev => ({ ...prev, [userId]: undefined }))
    setLoading({ userId, action: 'role' })
    try {
      await updateMemberRole(community.slug, userId, role)
      router.refresh()
    } catch (err) {
      const message = reportMemberError(err)
      setRowErrors(prev => ({ ...prev, [userId]: message }))
    } finally {
      setLoading(null)
    }
  }

  async function handleRemove(userId: string) {
    setRowErrors(prev => ({ ...prev, [userId]: undefined }))
    setLoading({ userId, action: 'remove' })
    try {
      await removeMember(community.slug, userId)
      dismissUser(userId)
      router.refresh()
    } catch (err) {
      const message = reportMemberError(err)
      setRowErrors(prev => ({ ...prev, [userId]: message }))
    } finally {
      setLoading(null)
    }
  }

  async function handleBan(userId: string, opts?: { reason?: string; expiresAt?: string }) {
    setDialogError(null)
    setLoading({ userId, action: 'ban' })
    try {
      await banMember(community.slug, userId, opts)
      setBanDialogUserId(null)
      dismissUser(userId)
      router.refresh()
    } catch (err) {
      setDialogError(reportMemberError(err))
    } finally {
      setLoading(null)
    }
  }

  async function handleTransferOwnership(userId: string) {
    setDialogError(null)
    setLoading({ userId, action: 'transfer' })
    try {
      await transferOwnership(community.slug, userId)
      setTransferDialogUserId(null)
      router.refresh()
    } catch (err) {
      setDialogError(reportMemberError(err))
    } finally {
      setLoading(null)
    }
  }

  return {
    ...paginated,
    banDialogUserId,
    dialogError,
    rowErrors,
    handleBan,
    handleLoadMore: paginated.loadMore,
    handleMakeModerator,
    handleRemove,
    handleRemoveModerator,
    handleTransferOwnership,
    isOwner: currentUserMembership?.role === 'owner',
    isModerator: currentUserMembership?.role === 'moderator',
    loading,
    members,
    setBanDialogUserId(id: string | null) {
      setDialogError(null)
      setBanDialogUserId(id)
    },
    setTransferDialogUserId(id: string | null) {
      setDialogError(null)
      setTransferDialogUserId(id)
    },
    transferDialogUserId,
    users,
  }
}

export type CommunityMembersManagerState = ReturnType<typeof useCommunityMembersManager>
