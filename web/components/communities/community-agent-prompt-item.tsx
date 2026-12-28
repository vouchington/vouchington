'use client'

import { communityAutomodActionLabel } from './community-automod-action-options'
import { CommunityRuleAction } from './community-rule-action'
// ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- CommunityAgentPromptItemActions holds the guard
import { Textarea } from '@/components/ui/textarea'
import {
  updateCommunityAgentPrompt,
  deleteCommunityAgentPrompt,
  allocateCommunityAgentPromptSlot,
  deallocateCommunityAgentPromptSlot,
  type CommunityAgentPrompt,
} from '@/lib/api/client/community-agent-prompts'
import onError, { onSuccess } from '@/lib/on-error'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { CommunityAgentPromptStatus } from './community-agent-prompt-status'
import { CommunityAgentPromptTestPanel } from './community-agent-prompt-test-panel'
import { CommunityAgentPromptItemActions } from './community-agent-prompt-item-actions'
import { useRowFocus } from '@vouchington/react-focus'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  prompt: CommunityAgentPrompt
  communitySlug: string
  onPromptUpdated?: (prompt: CommunityAgentPrompt | null) => void
}

export function CommunityAgentPromptItem({ prompt, communitySlug, onPromptUpdated }: Props) {
  const t = useTranslations()
  const router = useRouter()
  const [action, setAction] = useState<CommunityAgentPrompt['automod_action']>(
    prompt.automod_action,
  )
  const [isEditing, setIsEditing] = useState(false)
  const [isTesting, setIsTesting] = useState(false)
  const [editText, setEditText] = useState(prompt.prompt)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const rowFocus = useRowFocus({
    editingId: isEditing ? prompt.id : null,
    confirmingId: confirmDelete ? prompt.id : null,
  })
  const [isPending, startPending] = useTransition()
  const [isRefreshing, startRefreshing] = useTransition()

  const disabled = isPending || isRefreshing

  // `updated_at` changes only with the prompt text. A draft, test results or a delete confirmation for
  // the old text no longer apply, so close them. An action or slot change keeps them.
  const [shownVersion, setShownVersion] = useState(prompt.updated_at)
  if (shownVersion !== prompt.updated_at) {
    setShownVersion(prompt.updated_at)
    setIsEditing(false)
    setIsTesting(false)
    setConfirmDelete(false)
  }

  function refresh() {
    startRefreshing(() => router.refresh())
  }

  async function handleSaveEdit() {
    if (editText === prompt.prompt && action === prompt.automod_action) {
      setIsEditing(false)
      return
    }
    startPending(async () => {
      try {
        const updated = await updateCommunityAgentPrompt(communitySlug, prompt.id, {
          ...(prompt.can_edit_text && editText !== prompt.prompt ? { prompt: editText } : {}),
          ...(action !== prompt.automod_action ? { automod_action: action } : {}),
        })
        setIsEditing(false)
        onPromptUpdated?.(updated.community_agent_prompt)
        onSuccess(t('extracted.communities.communityAgentPromptItem.promptUpdated_8dc48c5d'))
        refresh()
      } catch (err) {
        onError(err, {
          fallback: t(
            'extracted.communities.communityAgentPromptItem.failedToUpdatePrompt_db9aad3c',
          ),
        })
      }
    })
  }

  async function handleDelete() {
    startPending(async () => {
      try {
        await deleteCommunityAgentPrompt(communitySlug, prompt.id)
        onPromptUpdated?.(null)
        onSuccess(t('extracted.communities.communityAgentPromptItem.promptDeleted_8e7b89b8'))
        refresh()
      } catch (err) {
        onError(err, {
          fallback: t(
            'extracted.communities.communityAgentPromptItem.failedToDeletePrompt_daaf861e',
          ),
        })
      }
    })
  }

  async function handleToggleAllocation() {
    startPending(async () => {
      try {
        if (prompt.is_slot_allocated) {
          await deallocateCommunityAgentPromptSlot(communitySlug, prompt.id)
          onPromptUpdated?.({ ...prompt, is_slot_allocated: false, activated_at: null })
          onSuccess(t('extracted.communities.communityAgentPromptItem.slotDeallocated_b7497458'))
        } else {
          await allocateCommunityAgentPromptSlot(communitySlug, prompt.id)
          onPromptUpdated?.({
            ...prompt,
            is_slot_allocated: true,
            activated_at: prompt.activated_at ?? new Date().toISOString(),
          })
          onSuccess(t('extracted.communities.communityAgentPromptItem.slotAllocated_417c6c1d'))
        }
        refresh()
      } catch (err) {
        onError(err, {
          fallback: t(
            'extracted.communities.communityAgentPromptItem.failedToUpdateSlotAllocation_11311ec6',
          ),
        })
      }
    })
  }

  return (
    <div
      ref={rowFocus}
      className='rounded-md border p-3 space-y-2'
      data-pw='community-agent-prompt-item'
    >
      <div
        className='flex flex-wrap items-start justify-between gap-2'
        data-focus-row={prompt.id}
      >
        <div className='min-w-0 space-y-1 text-sm'>
          {isEditing && prompt.can_edit_text ? (
            <Textarea
              value={editText}
              onChange={e => setEditText(e.target.value)}
              rows={4}
              disabled={disabled}
              aria-label={t(
                'extracted.communities.communityAgentPromptItem.editAgentPrompt_519966b7',
              )}
            />
          ) : (
            <p className='break-words'>
              {prompt.prompt.slice(0, 80)}
              {prompt.prompt.length > 80 ? '…' : ''}
            </p>
          )}
          {isEditing ? (
            <CommunityRuleAction
              value={action}
              onChange={setAction}
              disabled={disabled}
            />
          ) : (
            <p>{communityAutomodActionLabel(prompt.automod_action, t)}</p>
          )}
          <CommunityAgentPromptStatus prompt={prompt} />
        </div>
        <CommunityAgentPromptItemActions
          prompt={prompt}
          isEditing={isEditing}
          hasUnsavedEdit={editText !== prompt.prompt || action !== prompt.automod_action}
          disabled={disabled}
          confirmDelete={confirmDelete}
          t={t}
          onSaveEdit={handleSaveEdit}
          onCancelEdit={() => {
            setIsEditing(false)
            setEditText(prompt.prompt)
          }}
          onStartEdit={() => {
            setEditText(prompt.prompt)
            setAction(prompt.automod_action)
            setIsEditing(true)
          }}
          onToggleAllocation={handleToggleAllocation}
          onToggleTesting={() => setIsTesting(value => !value)}
          onRequestDelete={() => setConfirmDelete(true)}
          onDelete={handleDelete}
        />
      </div>
      {isTesting ? (
        <CommunityAgentPromptTestPanel
          prompt={prompt}
          communitySlug={communitySlug}
        />
      ) : null}
    </div>
  )
}
