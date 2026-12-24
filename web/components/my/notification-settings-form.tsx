'use client'

import Link from 'next/link'
import {
  DigestFrequencyField,
  EngagementEmailsSwitchRow,
  ModerationEmailsSwitchRow,
} from './notification-settings-fields'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import { ModerationSchedule } from './notification-settings-moderation-fields'
import { useNotificationSettings } from './use-notification-settings'
import type { NotificationSettingsState } from './notification-settings-types'

export type { NotificationSettingsState } from './notification-settings-types'

export function NotificationSettingsForm({
  initialSettings,
}: {
  initialSettings: NotificationSettingsState
}) {
  const t = useTranslations()
  const {
    pending,
    settings,
    loadError,
    loadingSettings,
    loadSettings,
    setCurrentSettings,
    markNotificationSettingDirty,
    updateNotificationSetting,
    handleDayToggle,
    timezoneOptions,
  } = useNotificationSettings(initialSettings)

  return (
    <div className='space-y-8'>
      <Link
        className='inline-block text-primary underline underline-offset-4'
        href='/my/posts/following'
      >
        {t('settings.notificationSettings.manageSeriesSubscriptions')}
      </Link>
      {loadError ? (
        <Alert variant='destructive'>
          <AlertDescription className='flex flex-wrap items-center justify-between gap-3'>
            <span>{t('settings.notificationSettings.loadError')}</span>
            <Button
              data-pw='notification-settings-form-retry'
              variant='outline'
              size='touchSm'
              loading={loadingSettings}
              disabled={loadingSettings}
              onClick={() => {
                void loadSettings()
              }}
            >
              {t('settings.notificationSettings.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <section className='space-y-4'>
        <h2 className='text-lg font-semibold'>
          {t('settings.notificationSettings.engagementTitle')}
        </h2>
        <EngagementEmailsSwitchRow
          checked={settings.is_engagement_emails_enabled}
          disabled={pending.has('is_engagement_emails_enabled')}
          onCheckedChange={enabled => {
            void updateNotificationSetting('is_engagement_emails_enabled', enabled)
          }}
        />
      </section>

      <section className='space-y-4'>
        <h2 className='text-lg font-semibold'>{t('settings.notificationSettings.digests')}</h2>
        <div className='grid gap-4 md:grid-cols-2'>
          <DigestFrequencyField
            id='news_digest_frequency'
            label={t('settings.notificationSettings.newsDigest')}
            value={settings.news_digest_frequency}
            disabled={pending.has('news_digest_frequency')}
            onChange={value => {
              void updateNotificationSetting('news_digest_frequency', value)
            }}
          />
          <DigestFrequencyField
            id='community_digest_frequency'
            label={t('settings.notificationSettings.communityDigest')}
            value={settings.community_digest_frequency}
            disabled={pending.has('community_digest_frequency')}
            onChange={value => {
              void updateNotificationSetting('community_digest_frequency', value)
            }}
          />
        </div>
      </section>

      <section className='space-y-4'>
        <h2 className='text-lg font-semibold'>
          {t('settings.notificationSettings.moderationTitle')}
        </h2>
        <ModerationEmailsSwitchRow
          checked={settings.is_moderation_emails_enabled}
          disabled={pending.has('is_moderation_emails_enabled')}
          onCheckedChange={enabled => {
            void updateNotificationSetting('is_moderation_emails_enabled', enabled)
          }}
        />
        {settings.is_moderation_emails_enabled && (
          <ModerationSchedule
            pending={pending}
            settings={settings}
            timezoneOptions={timezoneOptions}
            setCurrentSettings={setCurrentSettings}
            markNotificationSettingDirty={markNotificationSettingDirty}
            updateNotificationSetting={updateNotificationSetting}
            onDayToggle={handleDayToggle}
          />
        )}
      </section>
    </div>
  )
}
