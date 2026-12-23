/* oxlint-disable no-mistakes/playwright-literals -- Digest selectors derive stable values from a local discriminated union. */
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Switch } from '@/components/ui/switch'

export function DigestFrequencyField({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  id: 'news_digest_frequency' | 'community_digest_frequency'
  label: string
  value: 'none' | 'daily' | 'weekly'
  disabled: boolean
  onChange: (value: 'none' | 'daily' | 'weekly') => void
}) {
  const t = useTranslations()
  return (
    <div className='space-y-2'>
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value}
        disabled={disabled}
        onValueChange={next => onChange(next as typeof value)}
      >
        <SelectTrigger
          id={id}
          data-pw={`${id}-select`}
        >
          <SelectValue placeholder={label} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value='none'>{t('settings.notificationSettings.off')}</SelectItem>
          <SelectItem value='daily'>{t('settings.notificationSettings.daily')}</SelectItem>
          <SelectItem value='weekly'>{t('settings.notificationSettings.weekly')}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}

export function EngagementEmailsSwitchRow({
  checked,
  disabled,
  onCheckedChange,
}: {
  checked: boolean
  disabled: boolean
  onCheckedChange: (enabled: boolean) => void
}) {
  const t = useTranslations()
  return (
    <div className='flex items-start gap-4'>
      <Switch
        id='is_engagement_emails_enabled'
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        data-pw='engagement-emails-toggle'
      />
      <div className='space-y-1'>
        <Label htmlFor='is_engagement_emails_enabled'>
          {t('settings.notificationSettings.engagement')}
        </Label>
        <p className='text-sm text-muted-foreground'>
          {t('settings.notificationSettings.engagementHint')}
        </p>
      </div>
    </div>
  )
}

export function ModerationEmailsSwitchRow({
  checked,
  disabled,
  onCheckedChange,
}: {
  checked: boolean
  disabled: boolean
  onCheckedChange: (enabled: boolean) => void
}) {
  const t = useTranslations()
  return (
    <div className='flex items-start gap-4'>
      <Switch
        id='is_moderation_emails_enabled'
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        data-pw='moderation-emails-toggle'
      />
      <div className='space-y-1'>
        <Label htmlFor='is_moderation_emails_enabled'>
          {t('settings.notificationSettings.moderation')}
        </Label>
        <p className='text-sm text-muted-foreground'>
          {t('settings.notificationSettings.moderationHint')}
        </p>
      </div>
    </div>
  )
}
