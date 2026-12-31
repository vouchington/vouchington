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
  buildSendOptions,
  toggleFollowerSelection as toggleSelection,
  type Audience,
} from './follower-share-actions-utils'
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
  const [dialog, setDialog] = useState<'share' | 'send' | null>(null)
  const sharing = dialog === 'share'
  const dialogGenerationRef = useRef(0)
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
    setDialog(null)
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

  async function changeShare(removeId?: string) {
    if (sharePendingRef.current) return
    const contextGeneration = contextGenerationRef.current
    const dialogGeneration = dialogGenerationRef.current
    sharePendingRef.current = true
    setIsSharePending(true)

    try {
      if (removeId) {
        await deleteShare(removeId)
        if (contextGeneration === contextGenerationRef.current) {
          setShareId(undefined)
          onSuccess(t('shared.promptHistory.deleted'))
        }
        return
      }
      const share = entityType === 'post' ? sharePostWithFollowers : shareRssFeedItemWithFollowers
      const result =
        sharing && note.trim() ? await share(entityId, note.trim()) : await share(entityId)

      if (contextGeneration === contextGenerationRef.current) {
        setShareId(result.distribution_id)
        onSuccess(t('extracted.shared.useFollowerShareActions.shareQueued_d32e8704'))
        if (sharing && dialogGeneration === dialogGenerationRef.current) resetDialogState(false)
      }
    } catch (err) {
      if (contextGeneration === contextGenerationRef.current) {
        onError(err, {
          fallback: removeId
            ? t('extracted.api.errorHelpers.somethingWentWrong_ab827e3f')
            : t('extracted.shared.useFollowerShareActions.failedToShareWithFollowers_272673f8'),
        })
      }
    } finally {
      if (contextGeneration === contextGenerationRef.current) {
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
    const dialogGeneration = dialogGenerationRef.current
    sendPendingRef.current = true
    setIsSendPending(true)

    try {
      const body = buildSendOptions(audience, selectedFollowers, note.trim())
      if (entityType === 'post') {
        await sendPostToFollowers(entityId, body)
      } else {
        await sendRssFeedItemToFollowers(entityId, body)
      }

      if (contextGeneration === contextGenerationRef.current) {
        onSuccess(t('extracted.shared.useFollowerShareActions.sendQueued_11badc4f'))
        if (dialogGeneration === dialogGenerationRef.current) resetDialogState(false)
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

  function resetDialogState(open: boolean, mode: 'share' | 'send' = dialog ?? 'send') {
    dialogGenerationRef.current += 1
    setDialog(open ? mode : null)
    if (!open) {
      setNote('')
      setAudience('all_followers')
      setSelectedFollowers([])
    }
  }

  return {
    audience,
    currentUserId,
    handleSend,
    handleSendDialogOpen: () => resetDialogState(true, 'send'),
    handleShareDialogOpen: () => resetDialogState(true, 'share'),
    sharing,
    note,
    handleNoteChange: setNote,
    handleShare: () => changeShare(),
    handleDeleteShare: shareId ? () => changeShare(shareId) : undefined,
    isDialogOpen: dialog !== null,
    isSendPending,
    isSharePending,
    resetDialogState,
    selectedFollowers,
    handleAudienceChange: setAudience,
    toggleFollowerSelection,
  }
}
