'use client'
import { useId } from 'react'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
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
  const id = useId()
  return (
    <div className='grid gap-2 text-sm'>
      <span id={id}>
        {t('extracted.communities.communityAutomodActionForm.automodAction_83211784')}
      </span>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        disabled={disabled}
        onValueChange={action => {
          if (isCommunityAutomodActionSetting(action)) onChange(action)
        }}
      >
        {COMMUNITY_AUTOMOD_ACTIONS.map(action => (
          <Label
            key={action}
            className='flex items-center gap-2 py-1'
            htmlFor={`${id}-${action}`}
          >
            <RadioGroupItem
              id={`${id}-${action}`}
              value={action}
            />
            {communityAutomodActionLabel(action, t)}
          </Label>
        ))}
      </RadioGroup>
      <span className='text-muted-foreground'>{communityAutomodActionDescription(value, t)}</span>
    </div>
  )
}
