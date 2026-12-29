'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'

interface AddEmailFormProps {
  /** Another request is running, such as the removal of an address. */
  disabled?: boolean
  loading: boolean
  newEmail: string
  /** Only for a dialog. A form on a settings page has no Cancel button. */
  onCancel?: () => void
  onRequestVerification: (event: React.SubmitEvent<HTMLFormElement>) => void
  setNewEmail: (email: string) => void
}

export function AddEmailForm({
  disabled = false,
  loading,
  newEmail,
  onCancel,
  onRequestVerification,
  setNewEmail,
}: AddEmailFormProps) {
  const t = useTranslations()
  return (
    <form
      onSubmit={onRequestVerification}
      className='space-y-3'
    >
      <fieldset
        disabled={loading}
        className='min-w-0'
      >
        <div className='space-y-1'>
          <Label htmlFor='new-email'>
            {t('extracted.emailManager.addEmailForm.newEmailAddress_bb0d06f5')}
          </Label>
          <Input
            id='new-email'
            name='new-email'
            type='email'
            value={newEmail}
            onChange={e => setNewEmail(e.target.value)}
            placeholder={t('extracted.emailManager.addEmailForm.youExampleCom_53e6cdc3')}
            autoComplete='email'
            inputMode='email'
            spellCheck={false}
            autoCapitalize='none'
            required
          />
        </div>
      </fieldset>
      <div className='flex gap-2'>
        <Button
          data-pw='add-email-form-send-verification-code'
          type='submit'
          loading={loading}
          disabled={loading || disabled}
        >
          {loading
            ? t('extracted.emailManager.addEmailForm.sending_286a3af7')
            : t('extracted.emailManager.addEmailForm.sendVerificationCode_19e86d2b')}
        </Button>
        {onCancel && (
          <Button
            data-pw='add-email-form-cancel'
            type='button'
            variant='outline'
            onClick={onCancel}
          >
            {t('extracted.emailManager.addEmailForm.cancel_19766ed6')}
          </Button>
        )}
      </div>
    </form>
  )
}
