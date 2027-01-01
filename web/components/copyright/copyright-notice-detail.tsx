import type { Translator } from '@ts-shared/ui-messages'
import { formatUtcDate, formatUtcDateTime } from '@ts-shared/utils/format'
import Link from 'next/link'
import { userHref } from '@/lib/links/entity-href'
import {
  copyrightImageSurfaceLabel,
  type CopyrightNoticeDetail,
  type CopyrightNoticeResponseEligibility,
  type CopyrightParticipantNoticeDetail,
} from '@/types/copyright-notices'
import { CopyrightNoticeStatements } from './copyright-notice-statements'
import {
  copyrightRestrictionStatusLabel,
  copyrightTimelineEventLabel,
} from './copyright-timeline-event-label'
import { TextLink } from '@/components/ui/text-link'
import { copyrightCaseLabel } from './copyright-case-label'
import { CopyrightBreadcrumbs } from './copyright-breadcrumbs'

const EMPTY_STATEMENTS: CopyrightParticipantNoticeDetail['statements'] = []

export function CopyrightNoticeDetailView({
  notice,
  responseEligibility,
  statements = EMPTY_STATEMENTS,
  t,
  uiLocale,
}: {
  notice: CopyrightNoticeDetail
  statements?: CopyrightParticipantNoticeDetail['statements']
  responseEligibility: CopyrightNoticeResponseEligibility | null
  t: Translator
  uiLocale: string
}) {
  return (
    <section className='space-y-5'>
      <CopyrightBreadcrumbs title={t('shared.pageTitle.copyrightNotice')} />
      <div>
        <p className='text-sm text-muted-foreground'>{copyrightCaseLabel(notice, t)}</p>
        <h1 className='text-3xl font-bold'>Copyright notice</h1>
        <p className='text-sm text-muted-foreground'>
          Accepted {formatUtcDate(notice.accepted_at, uiLocale)}
        </p>
      </div>
      {notice.claimant && (
        <p className='text-sm text-muted-foreground'>
          Claimant:{' '}
          <Link
            className='underline'
            href={userHref({ id: notice.claimant.user_id })}
          >
            {notice.claimant.display_name}
          </Link>
        </p>
      )}
      <section>
        <h2 className='text-lg font-semibold'>Affected hosted material</h2>
        <ul className='mt-2 space-y-2'>
          {notice.targets.map(target => (
            <li
              key={target.id}
              className='rounded border p-3'
            >
              <p className='text-sm font-medium'>{copyrightImageSurfaceLabel(target.surface)}</p>
              {target.hosted_use_url ? (
                <TextLink
                  data-pw='copyright-notice-hosted-use-url'
                  href={target.hosted_use_url}
                  className='break-all underline'
                >
                  {target.hosted_use_url}
                </TextLink>
              ) : (
                <p>Hosted material is not visible to this viewer.</p>
              )}
              <p className='text-sm text-muted-foreground'>
                {t('shared.copyrightRestrictionStatus.label', {
                  status: copyrightRestrictionStatusLabel(target.restriction_status, t),
                })}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className='text-lg font-semibold'>Case timeline</h2>
        <ol className='mt-2 space-y-2'>
          {notice.timeline.map(event => (
            <li
              key={event.id}
              className='text-sm'
            >
              {copyrightTimelineEventLabel(event.event_type, t)}.{' '}
              {formatUtcDateTime(event.created_at, uiLocale)}
            </li>
          ))}
        </ol>
      </section>
      <CopyrightNoticeStatements
        t={t}
        statements={statements}
        uiLocale={uiLocale}
      />
      {notice.jurisdiction === 'us_dmca' &&
        responseEligibility?.viewer_role === 'poster' &&
        responseEligibility.respondable_target_ids.length > 0 && (
          <div className='flex flex-wrap gap-3'>
            <Link
              className='underline'
              href={`/copyright/notices/${notice.id}/appeal`}
            >
              Appeal
            </Link>
            <Link
              className='underline'
              href={`/copyright/notices/${notice.id}/counter-notice`}
            >
              Counter-notice
            </Link>
          </div>
        )}
    </section>
  )
}
