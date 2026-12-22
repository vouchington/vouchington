import type { Translator } from '@ts-shared/ui-messages'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import type { CopyrightParticipantNoticeDetail } from '@/types/copyright-notices'

export function CopyrightNoticeStatements({
  statements,
  t,
  uiLocale,
}: {
  statements: CopyrightParticipantNoticeDetail['statements']
  t: Translator
  uiLocale: string
}) {
  if (statements.length === 0) return null
  return (
    <section className='space-y-3'>
      <h2 className='text-lg font-semibold'>{t('copyright.statements.statementsAndDecisions')}</h2>
      {statements.map(statement => (
        <article
          key={statement.id}
          className='rounded border p-3'
        >
          <p className='text-sm text-muted-foreground'>
            {statement.state === 'failed'
              ? t('copyright.statements.deliveryFailed')
              : statement.state === 'bounced'
                ? t('copyright.statements.deliveryCouldNotComplete')
                : statement.sent_at
                  ? t('copyright.statements.sentDate', {
                      date: formatUtcDateTime(statement.sent_at, uiLocale),
                    })
                  : t('copyright.statements.deliveryPending')}
            {statement.sent_at && (statement.state === 'failed' || statement.state === 'bounced')
              ? ` · ${t('copyright.statements.sentDate', { date: formatUtcDateTime(statement.sent_at, uiLocale) })}`
              : null}
          </p>
          <p className='whitespace-pre-wrap [overflow-wrap:anywhere]'>{statement.text}</p>
        </article>
      ))}
    </section>
  )
}
