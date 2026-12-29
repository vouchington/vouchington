'use client'

import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { CommunityRestrictionType } from '@/types/api-responses'
import {
  DURATION_OPTIONS,
  formatRestrictionType,
  RESTRICTION_TYPES,
  type DurationValue,
  type RaidModeState,
} from './community-raid-mode-state'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  state: RaidModeState
  isBusy: boolean
  onSubmit: (event: React.SubmitEvent<HTMLFormElement>) => void
  onToggle: (type: CommunityRestrictionType, checked: boolean) => void
  onDurationChange: (duration: DurationValue) => void
  onReasonChange: (reason: string) => void
}

export function CommunityRaidModeForm({
  state,
  isBusy,
  onSubmit,
  onToggle,
  onDurationChange,
  onReasonChange,
}: Props) {
  const t = useTranslations()
  return (
    <form
      onSubmit={onSubmit}
      className='space-y-4 rounded-md border p-4'
    >
      <fieldset
        disabled={isBusy}
        className='min-w-0 space-y-4'
      >
        <div className='grid gap-3 sm:grid-cols-2'>
          {RESTRICTION_TYPES.map(type => (
            <div
              key={type}
              className='flex items-center gap-2'
            >
              <Checkbox
                id={`raid-mode-${type}`}
                checked={state.selectedTypes.has(type)}
                onCheckedChange={(checked: boolean | 'indeterminate') =>
                  onToggle(type, checked === true)
                }
              />
              <Label
                htmlFor={`raid-mode-${type}`}
                className='cursor-pointer font-normal'
              >
                {formatRestrictionType(type, t)}
              </Label>
            </div>
          ))}
        </div>

        <div className='grid gap-3 sm:grid-cols-[14rem_1fr]'>
          <div className='space-y-2'>
            <Label htmlFor='raid-mode-duration'>
              {t('extracted.communities.communityRaidModeForm.duration_4fc52a3c')}
            </Label>
            <Select
              value={state.duration}
              onValueChange={value => onDurationChange(value as DurationValue)}
            >
              <SelectTrigger id='raid-mode-duration'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DURATION_OPTIONS.map(option => (
                  <SelectItem
                    key={option.value}
                    value={option.value}
                  >
                    {t(option.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className='space-y-2'>
            <Label htmlFor='raid-mode-reason'>
              {t('extracted.communities.communityRaidModeForm.reason_f81ab834')}
            </Label>
            <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- CommunityRaidModePanel holds the guard
              id='raid-mode-reason'
              data-pw='community-raid-mode-reason'
              value={state.reason}
              onChange={event => onReasonChange(event.target.value)}
              maxLength={1000}
              rows={2}
              placeholder={t(
                'extracted.communities.communityRaidModeForm.optionalReasonForActivatingRaidMode_38fa6ffb',
              )}
            />
          </div>
        </div>
      </fieldset>
      <Button
        type='submit'
        size='sm'
        loading={isBusy}
        disabled={isBusy || state.selectedTypes.size === 0}
        data-pw='community-raid-mode-activate'
      >
        <ShieldAlert className='mr-2 h-4 w-4' />
        {t('extracted.communities.communityRaidModeForm.activate_24433c70')}
      </Button>
    </form>
  )
}
