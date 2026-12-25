'use client'

import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { updateMyUser } from '@/lib/api/client/users'
import { useFeatureFlags } from '@/lib/feature-flags/use-feature-flags'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import { useRuntimePublicConfig } from '@/lib/runtime-public-config-context'
import type { User } from '@/types/user'
import { useSettingsEdits } from './use-settings-edits'

const FIELD = 'is_fediverse_federation_enabled'

interface Props {
  user: Pick<User, 'id' | 'username' | typeof FIELD>
}

/** Off by default: turning it on makes the account readable by servers Vouchington does not control. */
export function FediverseFollowing({ user }: Props) {
  const t = useTranslations()
  const featureFlags = useFeatureFlags()
  const { siteHostname } = useRuntimePublicConfig()
  const { settings, pending, save } = useSettingsEdits(user, { [FIELD]: user[FIELD] ?? false })
  const isEnabled = settings[FIELD] ?? false
  const isSaving = pending.has(FIELD)
  // The flag stops new opt-ins. Someone already sharing with other servers can always turn it off.
  if (featureFlags.fediverse !== true && !isEnabled && !isSaving) return null

  async function handleChange(enabled: boolean) {
    try {
      await save(FIELD, enabled, () => updateMyUser(user.id, { [FIELD]: enabled }))
      onSuccess(
        enabled
          ? t('extracted.my.fediverseFollowing.turnedOn')
          : t('extracted.my.fediverseFollowing.turnedOff'),
      )
    } catch (err) {
      onError(err, { fallback: t('extracted.my.fediverseFollowing.saveFailed') })
    }
  }

  return (
    <section className='space-y-4'>
      <Separator />
      <h2 className='text-lg font-semibold'>{t('extracted.my.fediverseFollowing.title')}</h2>
      <div className='flex items-start gap-4'>
        <Switch
          id={FIELD}
          checked={isEnabled}
          onCheckedChange={handleChange}
          // The address is built from the username. Turning it off never needs one.
          disabled={isSaving || (!user.username && !isEnabled)}
          aria-describedby={`${FIELD}-description`}
          data-pw='fediverse-following-toggle'
        />
        <div className='space-y-1'>
          <Label htmlFor={FIELD}>{t('extracted.my.fediverseFollowing.label')}</Label>
          <div
            id={`${FIELD}-description`}
            className='space-y-1 text-sm text-muted-foreground'
          >
            <p>{t('extracted.my.fediverseFollowing.description')}</p>
            {user.username && siteHostname ? (
              <p>
                {t('extracted.my.fediverseFollowing.address')}{' '}
                <span
                  className='font-medium break-all text-foreground'
                  data-pw='fediverse-following-address'
                >
                  @{user.username}@{siteHostname}
                </span>
              </p>
            ) : null}
            {user.username ? null : <p>{t('extracted.my.fediverseFollowing.usernameRequired')}</p>}
          </div>
        </div>
      </div>
    </section>
  )
}
