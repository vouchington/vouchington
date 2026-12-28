'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'

interface InviteRecipient {
  email: string
  username: string
}

interface InviteRecipientFieldsProps extends InviteRecipient {
  disabled: boolean
  onChange: (recipient: InviteRecipient) => void
}

/** An invite goes to an email address or a username, so filling one clears the other. */
export function InviteRecipientFields({
  email,
  username,
  disabled,
  onChange,
}: InviteRecipientFieldsProps) {
  const t = useTranslations()
  return (
    <fieldset
      disabled={disabled}
      className='min-w-0 space-y-4'
    >
      <div className='space-y-2'>
        <Label htmlFor='invite-email'>
          {t('extracted.communities.inviteManager.emailAddress_f2488fd4')}
        </Label>
        <Input
          id='invite-email'
          type='email'
          value={email}
          onChange={e =>
            onChange({ email: e.target.value, username: e.target.value ? '' : username })
          }
          placeholder={t('extracted.communities.inviteManager.userExampleCom_b4c9a289')}
          data-pw='community-invites-email-input'
        />
      </div>
      <div className='space-y-2'>
        <Label htmlFor='invite-username'>
          {t('extracted.communities.inviteManager.orUsername_0cb007f9')}
        </Label>
        <Input
          id='invite-username'
          value={username}
          onChange={e => onChange({ email: e.target.value ? '' : email, username: e.target.value })}
          placeholder={t('extracted.communities.inviteManager.username_98f84095')}
        />
      </div>
    </fieldset>
  )
}
