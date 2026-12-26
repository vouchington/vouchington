'use client'

import onError, { onSuccess } from '@/lib/on-error'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

interface InviteCodeNoticeProps {
  code: string
  onDismiss: () => void
}

export function InviteCodeNotice({ code, onDismiss }: InviteCodeNoticeProps) {
  const t = useTranslations()
  const link = code.includes('/') ? code : null
  async function copyLink() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      onSuccess(t('extracted.actions.linkCopied_d12860c2'))
    } catch (err) {
      onError(err, { fallback: t('extracted.my.apiKeysManager.failedToCopyToClipboard_978a1dc5') })
    }
  }
  return (
    <div className='mb-4 rounded-md border bg-muted p-3'>
      <p className='text-sm'>
        {link
          ? t('extracted.communities.invitation.linkNotice')
          : t('extracted.communities.inviteManager.oneTimeCodeNotice')}
      </p>
      <p className='mt-2 font-mono text-sm'>{link ?? code}</p>
      {link && (
        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={copyLink}
        >
          {t('extracted.id.listPageActions.copyLink_dbf362d4')}
        </Button>
      )}
      <Button
        data-pw='invite-code-notice-dismiss'
        type='button'
        variant='ghost'
        size='sm'
        className='mt-2'
        onClick={onDismiss}
      >
        {t('extracted.communities.communityAutomodFlagsPanel.dismiss_48845bff')}
      </Button>
    </div>
  )
}
