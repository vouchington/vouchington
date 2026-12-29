import { useTranslations } from '@/lib/i18n/use-translations'

export function PostingReply() {
  const t = useTranslations()
  return (
    <output className='text-xs text-muted-foreground'>
      {t('extracted.comments.commentReplyForm.posting_e24da73e')}
    </output>
  )
}
