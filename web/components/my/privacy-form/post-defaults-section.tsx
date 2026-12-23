'use client'

import { PostDefaultSelect } from './post-default-select'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { VisibilitySectionsProps } from './visibility-sections'

export function PostDefaultsSection({ pending, settings, onChange }: VisibilitySectionsProps) {
  const t = useTranslations()
  const audienceOptions = [
    { value: 'everyone', label: t('extracted.my.audienceSelect.everyone_da2e5dc5') },
    { value: 'users', label: t('extracted.my.audienceSelect.loggedInUsers_81dac12b') },
    { value: 'followers', label: t('extracted.my.audienceSelect.followers_a145ab34') },
    { value: 'mutual_followers', label: t('extracted.my.audienceSelect.mutualFollowers_d9be0db7') },
  ]
  const privacyOptions = [
    { value: 'public', label: t('settings.privacy.postPublic') },
    { value: 'private', label: t('settings.privacy.postPrivate') },
  ]
  return (
    <section className='space-y-4'>
      <h2 className='text-lg font-semibold'>
        {t('extracted.privacyForm.visibilitySections.postDefaults_d4f71d9e')}
      </h2>
      <PostDefaultSelect
        id='default_post_broadcast'
        dataPw={{
          trigger: 'default-post-broadcast-select',
          options: {
            everyone: 'default-post-broadcast-option-everyone',
            users: 'default-post-broadcast-option-users',
            followers: 'default-post-broadcast-option-followers',
            mutual_followers: 'default-post-broadcast-option-mutual-followers',
          },
        }}
        label={t('settings.privacy.defaultAudience')}
        options={audienceOptions}
        value={settings.default_post_broadcast}
        onChange={value => onChange('default_post_broadcast', value)}
        disabled={pending.has('default_post_broadcast')}
      />
      <PostDefaultSelect
        id='default_post_privacy'
        dataPw={{
          trigger: 'default-post-privacy-select',
          options: {
            public: 'default-post-privacy-option-public',
            private: 'default-post-privacy-option-private',
          },
        }}
        label={t('settings.privacy.defaultPrivacy')}
        options={privacyOptions}
        value={settings.default_post_privacy}
        onChange={value => onChange('default_post_privacy', value)}
        disabled={pending.has('default_post_privacy')}
      />
    </section>
  )
}
