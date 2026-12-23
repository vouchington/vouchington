/* oxlint-disable no-mistakes/playwright-literals -- Static day rows derive stable data-pw values from a local constant table. */
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'

const DAYS_OF_WEEK = [1, 2, 3, 4, 5, 6, 7]

/** Day 1 is Monday, as is 1 January 2024. */
function formatDay(day: number, uiLocale: string): string {
  return new Intl.DateTimeFormat(uiLocale, { weekday: 'short', timeZone: 'UTC' }).format(
    Date.UTC(2024, 0, day),
  )
}

export function DaysField({
  disabled,
  selectedDays,
  onDayToggle,
}: {
  disabled: boolean
  selectedDays: number[]
  onDayToggle: (day: number, checked: boolean) => void
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  return (
    <div className='space-y-2'>
      <Label>{t('settings.notificationSettings.days')}</Label>
      <div className='flex flex-wrap gap-3'>
        {DAYS_OF_WEEK.map(day => {
          const selected = selectedDays.includes(day)
          return (
            <Label
              key={day}
              className='flex items-center gap-2 text-sm'
            >
              <Checkbox
                checked={selected}
                disabled={disabled || (selected && selectedDays.length === 1)}
                data-pw={`moderation-email-day-${day}`}
                onCheckedChange={checked => onDayToggle(day, checked === true)}
              />
              {formatDay(day, uiLocale)}
            </Label>
          )
        })}
      </div>
    </div>
  )
}
