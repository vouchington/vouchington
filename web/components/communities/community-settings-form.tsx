'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Button } from '@/components/ui/button'
import type { Community } from '@/types/api-responses'
import { CommunityDangerZone } from './community-danger-zone'
import { CommunitySettingsFields } from './community-settings-fields'
import { useCommunitySettingsForm } from './use-community-settings-form'
import { useTranslations } from '@/lib/i18n/use-translations'

interface CommunitySettingsFormProps {
  community: Community
  onArchived?: () => void
  onRestored?: () => void
}

export function CommunitySettingsForm({
  community,
  onArchived,
  onRestored,
}: CommunitySettingsFormProps) {
  const t = useTranslations()
  const form = useCommunitySettingsForm(community, onArchived, onRestored)

  return (
    <div className='space-y-8'>
      <form
        onSubmit={form.handleSubmit}
        className='space-y-4'
      >
        <UnsavedChangesGuard dirty={form.dirty} />
        <fieldset
          disabled={form.isBusy}
          className='min-w-0 space-y-4'
        >
          <CommunitySettingsFields {...form} />
        </fieldset>

        <Button
          type='submit'
          loading={form.isBusy}
          disabled={form.isBusy}
          data-pw='community-settings-save-button'
        >
          {form.isBusy
            ? t('extracted.comments.commentNodeEditForm.saving_dc85af8f')
            : t('shared.membership.saveSettings')}
        </Button>
      </form>

      <CommunityDangerZone {...form} />
    </div>
  )
}
