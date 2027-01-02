import type { Translator } from '@ts-shared/ui-messages'
import { formatUtcDate } from '@ts-shared/utils/format'
import Link from 'next/link'
import type { CopyrightParticipantNoticeDetail } from '@/types/copyright-notices'
import { CopyrightEuDisputeSettlements } from './copyright-eu-dispute-settlements'
import { CopyrightNoticeStatements } from './copyright-notice-statements'
import { TextLink } from '@/components/ui/text-link'
import { copyrightCaseLabel, copyrightJurisdictionLabel } from './copyright-case-label'
import { copyrightRestrictionStatusLabel } from './copyright-timeline-event-label'
import { CopyrightBreadcrumbs } from './copyright-breadcrumbs'

export function CopyrightEuNoticeDetail({
  notice,
  t,
  uiLocale,
}: {
  notice: Extract<CopyrightParticipantNoticeDetail, { jurisdiction: 'eu_dsa' }>
  t: Translator
  uiLocale: string
}) {
  const eu = notice.eu
  return (
    <section
      className='space-y-5'
      data-pw='copyright-eu-notice-detail'
    >
      <CopyrightBreadcrumbs title={t('shared.pages.titles.copyrightEuNotice')} />
      <div>
        <p className='text-sm text-muted-foreground'>
          {/* A notice waiting for review carries no claimant yet. */}
          {notice.claimant
            ? copyrightCaseLabel(notice, t)
            : `${copyrightJurisdictionLabel(notice.jurisdiction, t)} · ${notice.received_at.slice(0, 10)}`}
        </p>
        <h1 className='text-3xl font-bold'>EU copyright notice</h1>
        <p>Received {formatUtcDate(notice.received_at, uiLocale)}</p>
      </div>
      <section className='space-y-2'>
        <h2 className='text-lg font-semibold'>Decision</h2>
        {eu.reopened_at ? (
          <p>Your complaint was upheld. Staff are deciding this notice again.</p>
        ) : eu.outcome === null ? (
          <p>A moderator is reviewing this notice.</p>
        ) : (
          <p>
            {eu.outcome === 'restrict'
              ? 'The hosted material was restricted.'
              : 'No action was taken.'}
          </p>
        )}
        {eu.decided_at && <p>Decided {formatUtcDate(eu.decided_at, uiLocale)}</p>}
      </section>
      {notice.targets.length > 0 && (
        <section className='space-y-2'>
          <h2 className='text-lg font-semibold'>Affected hosted material</h2>
          <ul className='space-y-2'>
            {notice.targets.map(target => (
              <li
                key={target.id}
                className='rounded border p-4'
              >
                {target.hosted_use_url ? (
                  <TextLink
                    data-pw='copyright-eu-notice-hosted-use-url'
                    href={target.hosted_use_url}
                    className='break-all underline'
                  >
                    {target.hosted_use_url}
                  </TextLink>
                ) : (
                  <p>Hosted material is not visible to this viewer.</p>
                )}
                <p>
                  {t('shared.copyrightRestrictionStatus.label', {
                    status: copyrightRestrictionStatusLabel(target.restriction_status, t),
                  })}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <CopyrightNoticeStatements
        t={t}
        statements={notice.statements}
        uiLocale={uiLocale}
      />
      <section className='space-y-2'>
        <h2 className='text-lg font-semibold'>Your complaint</h2>
        {eu.complaint.request ? (
          <p>Your complaint has been received.</p>
        ) : eu.outcome === null ? (
          <p>You can complain after a decision is made.</p>
        ) : eu.reopened_at ? (
          <p>A new complaint will be available after staff make a new decision.</p>
        ) : eu.complaint.can_submit ? (
          <Link
            className='underline'
            href={`/copyright/notices/${notice.id}/complaint`}
          >
            Complain about this decision
          </Link>
        ) : (
          <p>A complaint cannot be submitted for this decision.</p>
        )}
        {eu.complaint.window_ends_at && (
          <p>Complaint period ends {formatUtcDate(eu.complaint.window_ends_at, uiLocale)}.</p>
        )}
        {eu.complaint.decision && (
          <div>
            <p>
              {eu.complaint.decision.staff_disposition === 'revoke'
                ? 'Your complaint was upheld.'
                : 'The original decision was maintained.'}
            </p>
            <p className='whitespace-pre-wrap [overflow-wrap:anywhere]'>
              {eu.complaint.decision.rationale}
            </p>
          </div>
        )}
      </section>
      <section className='space-y-2'>
        <h2 className='text-lg font-semibold'>Other redress routes</h2>
        <p>
          You may refer the dispute to a certified out-of-court dispute settlement body under DSA
          Article 21. You may also seek judicial redress.
        </p>
      </section>
      <CopyrightEuDisputeSettlements
        noticeId={notice.id}
        data={{
          copyright_eu_dispute_settlements: eu.dispute_settlements,
          page_info: eu.dispute_settlements_page_info,
        }}
      />
    </section>
  )
}
