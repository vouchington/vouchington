'use client'

import type { RefObject } from 'react'
import { ShareAudience } from './share-audience'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { useGuardedDismissal } from '@vouchington/react-unsaved-changes'
import { UnsavedChangesGuard } from './unsaved-changes-guard'
import { Textarea } from '@/components/ui/textarea'
import { useContentLimits } from '@/hooks/use-content-limits'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { PublicUser } from '@/types/user'
import type { Audience } from './follower-share-actions-utils'
import { FollowerSendAudienceToggle } from './follower-send-audience-toggle'
import { FollowerSendPicker } from './follower-send-picker'
import { useTranslations } from '@/lib/i18n/use-translations'

interface FollowerSendDialogProps {
  sharing?: boolean
  note?: string
  onNoteChange?: (note: string) => void
  open: boolean
  audience: Audience
  currentUserId: string
  isSendPending: boolean
  selectedFollowers: PublicUser[]
  onAudienceChange: (audience: Audience) => void
  onOpenChange: (open: boolean) => void
  onSend: () => void
  onToggleFollowerSelection: (follower: PublicUser) => void
  /** The menu button, when a menu item opened the dialog. The item is gone by the time it closes. */
  returnFocusRef?: RefObject<HTMLButtonElement | null>
}

export function FollowerSendDialog({
  sharing,
  note,
  onNoteChange,
  open,
  audience,
  currentUserId,
  isSendPending,
  selectedFollowers,
  onAudienceChange,
  onOpenChange,
  onSend,
  onToggleFollowerSelection,
  returnFocusRef,
}: FollowerSendDialogProps) {
  const t = useTranslations()
  const limit = useContentLimits()?.follower_distribution_note_max
  // The server trims the note before it applies the limit.
  const length = Array.from(note?.trim() ?? '').length
  const dismiss = useGuardedDismissal(onOpenChange)
  return (
    <Dialog
      open={open}
      onOpenChange={dismiss.handleOpenChange}
    >
      <DialogContent
        onFocusCapture={dismiss.handleFocusCapture}
        onCloseAutoFocus={event => {
          const menuButton = returnFocusRef?.current
          if (!menuButton) return
          event.preventDefault()
          menuButton.focus()
        }}
      >
        <UnsavedChangesGuard
          dismissal={dismiss.guard}
          dirty={open && Boolean(note)}
        />
        <DialogHeader>
          <DialogTitle data-pw='follower-send-dialog-title'>
            {sharing
              ? t('shared.shareWithNote')
              : t('extracted.shared.followerSendDialog.sendToFollowers_2359fc98')}
          </DialogTitle>
          <DialogDescription>
            {sharing
              ? t(
                  'extracted.shared.followerShareActionButtons.shareAppearsInYourFollowersFeed_3bcbcbb1',
                )
              : t(
                  'extracted.shared.followerSendDialog.notificationsAreOnlyDeliveredToPeople_ffe546a1',
                )}
          </DialogDescription>
          {sharing && <ShareAudience />}
        </DialogHeader>
        <div className='space-y-4'>
          <Label className='block text-sm'>
            {t('extracted.admin.membershipRefundForm.noteOptional_f9b73e1a')}
            <Textarea
              className='mt-2 block min-h-24 w-full rounded-md border p-2'
              data-pw='follower-note'
              dir='auto'
              value={note}
              onChange={event => onNoteChange?.(event.target.value)}
              disabled={isSendPending}
            />
            {limit && (
              <span>
                {length} / {limit}
              </span>
            )}
          </Label>
          {!sharing && (
            <FollowerSendAudienceToggle
              audience={audience}
              onAudienceChange={onAudienceChange}
            />
          )}

          {audience === 'selected_followers' ? (
            <FollowerSendPicker
              currentUserId={currentUserId}
              selectedFollowers={selectedFollowers}
              onToggleFollowerSelection={onToggleFollowerSelection}
            />
          ) : null}
        </div>
        <DialogFooter>
          <Button
            data-pw='follower-send-dialog-cancel'
            type='button'
            variant='outline'
            onClick={() => dismiss.handleOpenChange(false)}
          >
            {t('extracted.shared.followerSendDialog.cancel_19766ed6')}
          </Button>
          <Button
            type='button'
            loading={isSendPending}
            disabled={isSendPending || Boolean(limit && length > limit)}
            onClick={onSend}
            data-pw='follower-send-dialog-send-button'
          >
            {sharing
              ? t('shared.shareWithNote')
              : isSendPending
                ? t('extracted.shared.followerSendDialog.sending_286a3af7')
                : t('extracted.shared.followerSendDialog.sendNow_58803287')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
