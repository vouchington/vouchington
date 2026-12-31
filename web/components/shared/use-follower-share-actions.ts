'use client'

import { useEffect, useRef, useState } from 'react'
import {
  sharePostWithFollowers,
  deleteShare,
  sendPostToFollowers,
} from '@/lib/api/client/post-follower-distributions'
import {
  shareRssFeedItemWithFollowers,
  sendRssFeedItemToFollowers,
} from '@/lib/api/client/rss-feeds'
import type { PublicUser } from '@/types/user'
import onError, { onSuccess } from '@/lib/on-error'
import {
  toggleFollowerSelection as toggleSelection,
  type Audience,
} from './follower-share-actions-utils'
import type { FollowerDistributionSendBody } from '@/lib/api/client/follower-distributions'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useContentLimits } from '@/hooks/use-content-limits'

interface UseFollowerShareActionsOptions {
  entityType: 'post' | 'rss_feed_item'
  entityId: string
  currentUserId: string | null
}

export const useFollowerShareActions = ({
  entityType,
  entityId,
  currentUserId,
}: UseFollowerShareActionsOptions) => {
  const t = useTranslations()
  const maxSelectedFollowers = useContentLimits()?.follower_distribution_recipients_max
  const [isSharePending, setIsSharePending] = useState(false)
  const [isSendPending, setIsSendPending] = useState(false)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [shareId, setShareId] = useState<string>()
  const [note, setNote] = useState('')
  const [audience, setAudience] = useState<Audience>('all_followers')
  const [selectedFollowers, setSelectedFollowers] = useState<PublicUser[]>([])
  const contextKey = `${currentUserId ?? ''}\u0000${entityType}\u0000${entityId}`
  const [stateContextKey, setStateContextKey] = useState(contextKey)
  const sharePendingRef = useRef(false)
  const sendPendingRef = useRef(false)
  const contextGenerationRef = useRef(0)

  if (stateContextKey !== contextKey) {
    setStateContextKey(contextKey)
    setShareId(undefined)
    setIsSharePending(false)
    setIsSendPending(false)
    setIsDialogOpen(false)
    setSharing(false)
    setNote('')
    setAudience('all_followers')
    setSelectedFollowers([])
  }

  // A context change invalidates in-flight share/send results for the previous context.
  useEffect(() => {
    contextGenerationRef.current += 1
    sharePendingRef.current = false
    sendPendingRef.current = false
  }, [contextKey])

  async function handleShare() {
    if (sharePendingRef.current) return
    const contextGeneration = contextGenerationRef.current
    sharePendingRef.current = true
    setIsSharePending(true)

    try {
      const share = entityType === 'post' ? sharePostWithFollowers : shareRssFeedItemWithFollowers
      const result =
        sharing && note.trim() ? await share(entityId, note.trim()) : await share(entityId)

      if (contextGeneration === contextGenerationRef.current) {
        setShareId(result.distribution_id)
        onSuccess(t('extracted.shared.useFollowerShareActions.shareQueued_d32e8704'))
        if (sharing) resetDialogState(false)
      }
    } catch (err) {
      if (contextGeneration === contextGenerationRef.current) {
        onError(err, {
          fallback: t(
            'extracted.shared.useFollowerShareActions.failedToShareWithFollowers_272673f8',
          ),
        })
      }
    } finally {
      if (contextGeneration === contextGenerationRef.current) {
        sharePendingRef.current = false
        setIsSharePending(false)
      }
    }
  }

  async function handleDeleteShare() {
    if (!shareId || sharePendingRef.current) return
    const generation = contextGenerationRef.current
    sharePendingRef.current = true
    setIsSharePending(true)
    try {
      await deleteShare(shareId)
      if (generation === contextGenerationRef.current) {
        setShareId(undefined)
        onSuccess(t('shared.promptHistory.deleted'))
      }
    } catch (error) {
      if (generation === contextGenerationRef.current)
        onError(error, { fallback: t('extracted.api.errorHelpers.somethingWentWrong_ab827e3f') })
    } finally {
      if (generation === contextGenerationRef.current) {
        sharePendingRef.current = false
        setIsSharePending(false)
      }
    }
  }

  async function handleSend() {
    if (sendPendingRef.current) return
    if (audience === 'selected_followers' && selectedFollowers.length === 0) {
      const message = t(
        'extracted.shared.useFollowerShareActions.chooseAtLeastOneFollower_5cdae0cc',
      )
      onError(new Error(message), {
        fallback: message,
        skipSentry: true,
      })
      return
    }

    const contextGeneration = contextGenerationRef.current
    sendPendingRef.current = true
    setIsSendPending(true)

    try {
      const selectedFollowerIds = selectedFollowers.map(follower => follower.id)
      const body = buildSendOptions(audience, selectedFollowerIds)
      if (note.trim()) body.note = note.trim()
      if (entityType === 'post') {
        await sendPostToFollowers(entityId, body)
      } else {
        await sendRssFeedItemToFollowers(entityId, body)
      }

      if (contextGeneration === contextGenerationRef.current) {
        onSuccess(t('extracted.shared.useFollowerShareActions.sendQueued_11badc4f'))
        resetDialogState(false)
      }
    } catch (err) {
      if (contextGeneration === contextGenerationRef.current) {
        onError(err, {
          fallback: t('extracted.shared.useFollowerShareActions.failedToSendToFollowers_6a759de3'),
        })
      }
    } finally {
      if (contextGeneration === contextGenerationRef.current) {
        sendPendingRef.current = false
        setIsSendPending(false)
      }
    }
  }

  function toggleFollowerSelection(follower: PublicUser) {
    const next = toggleSelection(selectedFollowers, follower, maxSelectedFollowers)
    if (next === selectedFollowers) {
      const message = t('extracted.shared.useFollowerShareActions.youCanSelectUpTo100_ca2448f2', {
        max: maxSelectedFollowers,
      })
      onError(new Error(message), {
        fallback: message,
        skipSentry: true,
      })
      return
    }
    setSelectedFollowers(next)
  }

  function resetDialogState(open: boolean) {
    setIsDialogOpen(open)

    if (!open) {
      setSharing(false)
      setNote('')
      setAudience('all_followers')
      setSelectedFollowers([])
    }
  }

  function handleSendDialogOpen() {
    resetDialogState(true)
  }

  return {
    audience,
    currentUserId,
    handleSend,
    handleSendDialogOpen,
    handleShareDialogOpen: () => {
      setSharing(true)
      resetDialogState(true)
    },
    sharing,
    note,
    setNote,
    handleShare,
    deleteShare: shareId ? handleDeleteShare : undefined,
    isDialogOpen,
    isSendPending,
    isSharePending,
    resetDialogState,
    selectedFollowers,
    handleAudienceChange: setAudience,
    toggleFollowerSelection,
  }
}

function buildSendOptions(
  audience: Audience,
  selectedFollowerIds: string[],
): FollowerDistributionSendBody {
  return audience === 'all_followers'
    ? { audience }
    : { audience, recipient_user_ids: selectedFollowerIds }
}
