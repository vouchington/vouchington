'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { cn } from '@/lib/utils'

/** The sender note a report is about, set apart from the reporter's own comment. */
export function ReportedNoteQuote({ note, className }: { note: string; className?: string }) {
  const t = useTranslations()
  return (
    <figure
      className='min-w-0 space-y-1'
      data-pw='reported-note'
    >
      <figcaption className='text-sm font-medium'>{t('shared.reportedNote.label')}</figcaption>
      <blockquote
        className={cn(
          'rounded-md border bg-muted px-3 py-2 text-start text-sm whitespace-pre-wrap wrap-anywhere text-foreground',
          className,
        )}
        lang=''
        dir='auto'
      >
        {note}
      </blockquote>
    </figure>
  )
}
