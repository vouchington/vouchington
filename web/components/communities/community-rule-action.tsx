'use client'
import type { CommunityAutomodActionSetting } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'
import {
  COMMUNITY_AUTOMOD_ACTIONS,
  communityAutomodActionLabel,
  communityAutomodActionDescription,
  isCommunityAutomodActionSetting,
} from './community-automod-action-options'

export function CommunityRuleAction({
  value,
  onChange,
  disabled,
}: {
  value: CommunityAutomodActionSetting
  onChange: (action: CommunityAutomodActionSetting) => void
  disabled: boolean
}) {
  const t = useTranslations()
  return (
    <label className='grid gap-1 text-sm'>
      <span>{t('extracted.communities.communityAutomodActionForm.automodAction_83211784')}</span>
      <select
        className='rounded-md border bg-background p-2'
        disabled={disabled}
        value={value}
        onChange={event => {
          const action = event.target.value
          if (isCommunityAutomodActionSetting(action)) onChange(action)
        }}
      >
        {COMMUNITY_AUTOMOD_ACTIONS.map(action => (
          <option
            key={action}
            value={action}
          >
            {communityAutomodActionLabel(action, t)}
          </option>
        ))}
      </select>
      <span className='text-muted-foreground'>{communityAutomodActionDescription(value, t)}</span>
    </label>
  )
}
