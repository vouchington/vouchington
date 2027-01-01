'use client'

import { toast } from 'sonner'
import { useState } from 'react'
import { ApiError } from '@vouchington/api-client'
import { useOptionalMessagesSidebar } from '@/lib/messages-sidebar-context'
import { useRouter } from 'next/navigation'
import {
  addConversationParticipant,
  getActiveParticipants,
  getConversationParticipantPolicy,
  removeConversationParticipant,
  updateConversationParticipantPolicy,
} from '@/lib/api/client/messages'
import { isSignedOutError } from '@/lib/api/signed-out-error'
import onError from '@/lib/on-error'
import type { DirectMessageParticipant } from '@/types/messages'
import type { UserSearchResult } from '@/types/user'
import { useTranslations } from '@/lib/i18n/use-translations'

export interface ParticipantRosterProps {
  conversationId: string
  currentUserId: string
  isOwner: boolean
  initialParticipants: DirectMessageParticipant[]
  initialParticipantAddPolicy: 'owner_only' | 'all_members'
  sending?: boolean
  onLeavingChange?: (leaving: boolean) => void
  onParticipantsChange?: (participants: DirectMessageParticipant[]) => void
}

export function useParticipantRoster({
  conversationId,
  currentUserId,
  isOwner,
  initialParticipants,
  initialParticipantAddPolicy,
  onLeavingChange,
  onParticipantsChange,
}: ParticipantRosterProps) {
  const t = useTranslations()
  const router = useRouter()
  const sidebar = useOptionalMessagesSidebar()
  const [localParticipants, setLocalParticipants] = useState(initialParticipants)
  const participants = onParticipantsChange ? initialParticipants : localParticipants
  const [policy, setPolicy] = useState(initialParticipantAddPolicy)
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null)
  const [updating, setUpdating] = useState(false)

  const canAdd = isOwner || policy === 'all_members'
  const existingUserIds = new Set(
    participants.map(p => p.user_id).filter((id): id is string => id !== null),
  )

  function updateRoster(updated: DirectMessageParticipant[]) {
    if (onParticipantsChange) onParticipantsChange(updated)
    else setLocalParticipants(updated)
  }

  function warnAboutStaleRoster(err: unknown) {
    const warning = t('shared.requestError.participantRefresh')
    const message = onError(err, { fallback: warning, useServerMessage: isSignedOutError(err) })
    // A sign-in action or a rate limit can replace the fallback without refreshing this tab.
    if (message !== warning) toast.error(warning)
  }

  async function refreshRoster() {
    try {
      const [roster, currentPolicy] = await Promise.all([
        getActiveParticipants(conversationId),
        getConversationParticipantPolicy(conversationId),
      ])
      updateRoster(roster)
      setPolicy(currentPolicy)
      return true
    } catch (err) {
      warnAboutStaleRoster(err)
      return false
    }
  }

  async function handleAddParticipant(user: UserSearchResult) {
    if (updating) return
    setUpdating(true)
    try {
      const result = await addConversationParticipant(conversationId, user.id)
      updateRoster(result.participants)
    } catch (err) {
      const messages: Record<string, string> = {
        CONVERSATION_MESSAGES_REFUSED: t('shared.requestError.participantRefused'),
        CONVERSATION_PARTICIPANT_BLOCKED: t('shared.requestError.participantBlocked'),
        CONVERSATION_PARTICIPANT_LIMIT: t('shared.requestError.participantLimit'),
      }
      const explanation = err instanceof ApiError && err.code ? messages[err.code] : undefined
      if (
        err instanceof ApiError &&
        (err.status === 403 || err.status === 409 || err.code === 'CONVERSATION_PARTICIPANT_LIMIT')
      ) {
        if (!(await refreshRoster()) && !explanation) return
      }
      onError(err, {
        useServerMessage: isSignedOutError(err),
        fallback:
          explanation ?? t('extracted.messages.participantsPanel.failedToAddParticipant_a1104c84'),
      })
    } finally {
      setUpdating(false)
    }
  }

  async function handleRemoveParticipant(userId: string) {
    if (updating) return
    setUpdating(true)
    setPendingRemoveId(null)
    if (userId === currentUserId) onLeavingChange?.(true)
    try {
      try {
        await removeConversationParticipant(conversationId, userId)
      } catch (err) {
        if (userId === currentUserId || !(err instanceof ApiError && err.status === 404)) throw err
      }
      if (userId === currentUserId) {
        sidebar?.removeConversation(conversationId)
        router.push('/messages')
        return
      }
      try {
        updateRoster(await getActiveParticipants(conversationId))
      } catch (err) {
        updateRoster(participants.filter(p => p.user_id !== userId))
        warnAboutStaleRoster(err)
      }
    } catch (err) {
      if (userId === currentUserId) onLeavingChange?.(false)
      onError(err, {
        fallback: t('extracted.messages.participantsPanel.failedToRemoveParticipant_16c63aa8'),
      })
    } finally {
      setUpdating(false)
    }
  }

  async function handlePolicyChange(newPolicy: 'owner_only' | 'all_members') {
    if (updating || newPolicy === policy) return
    setUpdating(true)
    try {
      await updateConversationParticipantPolicy(conversationId, newPolicy)
      setPolicy(newPolicy)
    } catch (err) {
      onError(err, {
        fallback: t('extracted.messages.participantsPanel.failedToUpdatePolicy_7ed6e98a'),
      })
    } finally {
      setUpdating(false)
    }
  }

  return {
    participants,
    policy,
    pendingRemoveId,
    setPendingRemoveId,
    updating,
    canAdd,
    existingUserIds,
    handleAddParticipant,
    handleRemoveParticipant,
    handlePolicyChange,
  }
}
