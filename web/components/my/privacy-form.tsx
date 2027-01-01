'use client'

import { startTransition, useOptimistic } from 'react'
import { mayHaveCommitted } from '@/lib/api/write-outcome'
import { useRouter } from 'next/navigation'
import { useSettingsEdits } from './use-settings-edits'
import { updateMyUser } from '@/lib/api/client/users'
import type { User } from '@/types/user'
import onError, { onSuccess } from '@/lib/on-error'
import { PrivacyToggles } from './privacy-form/privacy-toggles'
import { PostDefaultsSection } from './privacy-form/post-defaults-section'
import {
  ActivityVisibilitySection,
  MessagingSection,
  ProfileVisibilitySection,
} from './privacy-form/visibility-sections'
import { useTranslations } from '@/lib/i18n/use-translations'

type PrivacyFormInitialUser = Pick<
  User,
  | 'id'
  | 'cards_visibility'
  | 'rewards_program_statuses_visibility'
  | 'spending_categories_visibility'
  | 'follows_visibility'
  | 'topic_follows_visibility'
  | 'rss_feed_follows_visibility'
  | 'community_memberships_visibility'
  | 'followers_visibility'
  | 'likes_visibility'
  | 'shares_visibility'
  | 'direct_messages_audience'
  | 'default_post_broadcast'
  | 'default_post_privacy'
  | 'processing_restricted_at'
  | 'should_receive_third_party_marketing'
>

export function PrivacyForm({ initialUser }: { initialUser: PrivacyFormInitialUser }) {
  return (
    <PrivacyFields
      key={initialUser.id}
      initialUser={initialUser}
    />
  )
}

function PrivacyFields({ initialUser }: { initialUser: PrivacyFormInitialUser }) {
  const t = useTranslations()
  const router = useRouter()
  const userId = initialUser.id

  const {
    settings,
    pending: writing,
    save,
  } = useSettingsEdits(initialUser, {
    cards_visibility: initialUser.cards_visibility ?? 'everyone',
    rewards_program_statuses_visibility:
      initialUser.rewards_program_statuses_visibility ?? 'everyone',
    spending_categories_visibility: initialUser.spending_categories_visibility ?? 'nobody',
    follows_visibility: initialUser.follows_visibility ?? 'everyone',
    topic_follows_visibility: initialUser.topic_follows_visibility ?? 'everyone',
    rss_feed_follows_visibility: initialUser.rss_feed_follows_visibility ?? 'everyone',
    community_memberships_visibility: initialUser.community_memberships_visibility ?? 'everyone',
    followers_visibility: initialUser.followers_visibility ?? 'everyone',
    likes_visibility: initialUser.likes_visibility ?? 'everyone',
    shares_visibility: initialUser.shares_visibility ?? 'everyone',
    direct_messages_audience: initialUser.direct_messages_audience ?? 'everyone',
    default_post_broadcast: initialUser.default_post_broadcast ?? 'everyone',
    default_post_privacy: initialUser.default_post_privacy ?? 'public',
    processing_restricted_at: initialUser.processing_restricted_at != null,
    should_receive_third_party_marketing: initialUser.should_receive_third_party_marketing ?? false,
  })

  type SettingsKey = keyof typeof settings

  // Keep only the affected fields locked until the refreshed route commits.
  const [pending, markRefreshing] = useOptimistic(writing, (fields, field: SettingsKey) =>
    new Set(fields).add(field),
  )

  async function updatePrivacySetting(field: SettingsKey, value: string | boolean) {
    if (value === settings[field] || pending.has(field)) return
    try {
      await save(field, value, () => updateMyUser(userId, { [field]: value }))
      // ShareAudience uses the root auth snapshot; the settings broadcast skips this tab.
      if (field === 'shares_visibility') router.refresh()
      onSuccess(t('extracted.my.privacyForm.privacySettingUpdated_3c09f089'))
    } catch (err) {
      if (mayHaveCommitted(err)) {
        startTransition(() => {
          markRefreshing(field)
          router.refresh()
        })
      }
      onError(err, {
        fallback: t('extracted.my.privacyForm.failedToUpdatePrivacySetting_d08bc692'),
        tags: { form: 'my-privacy', field },
      })
    }
  }

  return (
    <div className='space-y-8'>
      <ActivityVisibilitySection
        pending={pending}
        settings={settings}
        onChange={updatePrivacySetting}
      />
      <MessagingSection
        pending={pending}
        settings={settings}
        onChange={updatePrivacySetting}
      />
      <ProfileVisibilitySection
        pending={pending}
        settings={settings}
        onChange={updatePrivacySetting}
      />
      <PostDefaultsSection
        pending={pending}
        settings={settings}
        onChange={updatePrivacySetting}
      />
      <PrivacyToggles
        pending={pending}
        processingRestricted={settings.processing_restricted_at}
        thirdPartyMarketing={settings.should_receive_third_party_marketing}
        onMarketingChange={enabled =>
          updatePrivacySetting('should_receive_third_party_marketing', enabled)
        }
        onRestrictProcessingChange={enabled =>
          updatePrivacySetting('processing_restricted_at', enabled)
        }
      />
    </div>
  )
}
