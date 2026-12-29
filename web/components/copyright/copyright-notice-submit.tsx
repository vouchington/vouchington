import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CopyrightNoticeSubmit({
  pending,
  missing,
}: {
  pending: boolean
  missing: string[]
}) {
  const t = useTranslations()
  return (
    <>
      <Button
        data-pw='copyright-notice-form-submit'
        type='submit'
        disabled={pending || missing.length > 0}
      >
        {t('extracted.actions.submitNotice_7b7840f4')}
      </Button>
      {missing.length > 0 && (
        <p
          data-pw='copyright-notice-form-missing-hint'
          className='text-sm text-muted-foreground'
        >
          {t('copyright.noticeForm.toSubmit', { reasons: missing.join('; ') })}
        </p>
      )}
    </>
  )
}
