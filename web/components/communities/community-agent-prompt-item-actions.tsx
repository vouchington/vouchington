import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Button } from '@/components/ui/button'
import { FlaskConical } from 'lucide-react'
import type { CommunityAgentPrompt } from '@/lib/api/client/community-agent-prompts'
import type { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  prompt: CommunityAgentPrompt
  isEditing: boolean
  hasUnsavedEdit: boolean
  disabled: boolean
  confirmDelete: boolean
  t: ReturnType<typeof useTranslations>
  onSaveEdit: () => void
  onCancelEdit: () => void
  onStartEdit: () => void
  onToggleAllocation: () => void
  onToggleTesting: () => void
  onRequestDelete: () => void
  onDelete: () => void
}

export function CommunityAgentPromptItemActions({
  prompt,
  isEditing,
  hasUnsavedEdit,
  disabled,
  confirmDelete,
  t,
  onSaveEdit,
  onCancelEdit,
  onStartEdit,
  onToggleAllocation,
  onToggleTesting,
  onRequestDelete,
  onDelete,
}: Props) {
  return (
    <div className='flex flex-wrap gap-1 shrink-0'>
      {isEditing ? (
        <>
          <UnsavedChangesGuard dirty={hasUnsavedEdit && !disabled} />
          <Button
            data-pw='community-agent-prompt-item-actions-save'
            size='touchSm'
            onClick={onSaveEdit}
            disabled={disabled}
          >
            {t('extracted.communities.communityAgentPromptItem.save_1509f561')}
          </Button>
          <Button
            data-pw='community-agent-prompt-item-actions-cancel'
            size='touchSm'
            variant='ghost'
            onClick={onCancelEdit}
            disabled={disabled}
          >
            {t('extracted.communities.communityAgentPromptItem.cancel_19766ed6')}
          </Button>
        </>
      ) : (
        <Button
          data-pw='community-agent-prompt-item-actions-edit'
          data-focus-return
          size='touchSm'
          variant='outline'
          onClick={onStartEdit}
          disabled={disabled}
        >
          {t('extracted.communities.communityAgentPromptItem.edit_464c4ffd')}
        </Button>
      )}
      <Button
        data-pw='community-agent-prompt-item-actions-toggle-allocation'
        size='touchSm'
        variant='outline'
        onClick={onToggleAllocation}
        disabled={disabled}
      >
        {prompt.is_slot_allocated
          ? t('shared.automodPrompt.deallocate')
          : t('shared.automodPrompt.allocate')}
      </Button>
      <Button
        data-pw='community-agent-prompt-item-actions-test'
        size='touchSm'
        variant='outline'
        onClick={onToggleTesting}
        disabled={disabled}
      >
        <FlaskConical className='size-4' />
        {t('extracted.communities.communityAgentPromptItem.test_532eaabd')}
      </Button>
      {confirmDelete ? (
        <Button
          data-pw='community-agent-prompt-item-actions-confirm-delete'
          data-focus-confirm
          size='touchSm'
          variant='destructive'
          onClick={onDelete}
          disabled={disabled}
        >
          {t('extracted.communities.communityAgentPromptItem.confirmDelete_a7f54311')}
        </Button>
      ) : (
        <Button
          data-pw='community-agent-prompt-item-actions-delete'
          size='touchSm'
          variant='ghost'
          onClick={onRequestDelete}
          disabled={disabled}
        >
          {t('extracted.communities.communityAgentPromptItem.delete_e2d0a549')}
        </Button>
      )}
    </div>
  )
}
