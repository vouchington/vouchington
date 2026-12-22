export const dynamic = 'force-dynamic'

import { getMyEvalKeys } from '@/lib/api/server/api-keys'
import { Suspense } from 'react'
import { EvalKeySettings } from '@/components/my/eval-key-removal'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { PrivacyForm } from '@/components/my/privacy-form'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getTranslations } from '@/lib/i18n/get-translations'

export const generateMetadata = translatedNoIndexMetadata('extracted.privacy.page.privacy_54a57c31')

export default async function PrivacyPage() {
  const [t, currentUser] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!currentUser) redirect('/login')
  const keys = getMyEvalKeys()
    .then(response => response.results)
    .catch(() => null)

  return (
    <div className='space-y-6'>
      <SettingsPageHeader
        title={t('extracted.privacy.page.privacy_54a57c31')}
        description={t('extracted.privacy.page.controlWhoCanSeeYourActivity_50daae77')}
      />
      <PrivacyForm
        initialUser={{
          id: currentUser.id,
          cards_visibility: currentUser.cards_visibility,
          rewards_program_statuses_visibility: currentUser.rewards_program_statuses_visibility,
          spending_categories_visibility: currentUser.spending_categories_visibility,
          follows_visibility: currentUser.follows_visibility,
          topic_follows_visibility: currentUser.topic_follows_visibility,
          rss_feed_follows_visibility: currentUser.rss_feed_follows_visibility,
          community_memberships_visibility: currentUser.community_memberships_visibility,
          followers_visibility: currentUser.followers_visibility,
          likes_visibility: currentUser.likes_visibility,
          direct_messages_audience: currentUser.direct_messages_audience,
          default_post_broadcast: currentUser.default_post_broadcast,
          default_post_privacy: currentUser.default_post_privacy,
          processing_restricted_at: currentUser.processing_restricted_at,
          should_receive_third_party_marketing: currentUser.should_receive_third_party_marketing,
        }}
      />
      <Suspense
        fallback={null}
        key={currentUser.id}
      >
        <EvalKeySettings keysPromise={keys} />
      </Suspense>
    </div>
  )
}
