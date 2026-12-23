export const dynamic = 'force-dynamic'

import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { NotificationSettingsForm } from '@/components/my/notification-settings-form'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { getTranslations } from '@/lib/i18n/get-translations'
import { requireCurrentUser } from '@/lib/auth/require-current-user'

export const generateMetadata = translatedNoIndexMetadata('shared.pageTitle.notificationSettings')

export default async function NotificationSettingsPage() {
  const currentUser = await requireCurrentUser()
  const t = await getTranslations()
  return (
    <div className='space-y-6'>
      <SettingsPageHeader
        title={t('extracted.intents.productCommunication.notifications_78801183')}
        description={t('shared.pageTitle.notificationSettingsDescription')}
      />
      <NotificationSettingsForm
        initialSettings={{
          is_engagement_emails_enabled: currentUser.is_engagement_emails_enabled ?? true,
          news_digest_frequency: currentUser.news_digest_frequency ?? 'weekly',
          is_moderation_emails_enabled: currentUser.is_moderation_emails_enabled ?? true,
          community_digest_frequency: currentUser.community_digest_frequency ?? 'weekly',
          moderation_email_cadence: currentUser.moderation_email_cadence ?? 'daily',
          moderation_email_days_of_week: currentUser.moderation_email_days_of_week ?? [
            1, 2, 3, 4, 5,
          ],
          moderation_email_time_of_day: currentUser.moderation_email_time_of_day ?? '09:00',
          moderation_email_timezone: currentUser.moderation_email_timezone ?? 'America/Los_Angeles',
        }}
      />
    </div>
  )
}
