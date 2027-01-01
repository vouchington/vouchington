import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { formatUtcDate } from '@ts-shared/utils/format'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getCopyrightNotices } from '@/lib/api/server/copyright-notices'
import { userHref } from '@/lib/links/entity-href'
import Link from 'next/link'
import { copyrightCaseLabel } from '@/components/copyright/copyright-case-label'
import { EmptyState } from '@/components/shared/empty-state'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { CopyrightBreadcrumbs } from '@/components/copyright/copyright-breadcrumbs'
export const dynamic = 'force-dynamic'
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createNoIndexMetadata(t('copyright.pageTitle.notices'))
}
export default async function CopyrightNoticesPage({
  searchParams,
}: {
  searchParams: Promise<{ after?: string | string[] }>
}) {
  await requireCurrentUser()
  const { after } = await searchParams
  const [t, uiLocale, notices] = await Promise.all([
    getTranslations(),
    getResolvedUiLocale(),
    getCopyrightNotices({ after: typeof after === 'string' ? after : undefined }),
  ])
  return (
    <div className='max-w-3xl space-y-5'>
      <CopyrightBreadcrumbs title={t('copyright.pageTitle.notices')} />
      <AdminPageHeader title='Accepted copyright notices' />
      <p className='text-muted-foreground'>
        Case records show a claimant&apos;s current public profile. They exclude private legal
        identity, correspondence, evidence, and agent analysis.
      </p>
      {notices.copyright_notices.length === 0 && !notices.page_info.has_next_page && (
        <EmptyState
          title={t('copyright.notices.emptyTitle')}
          description={t('copyright.notices.emptyDescription')}
          icon='inbox'
        />
      )}
      <ul className='space-y-3'>
        {notices.copyright_notices.map(notice => (
          <li
            key={notice.id}
            className='rounded border p-4'
          >
            <Link
              className='font-medium underline'
              href={`/copyright/notices/${notice.id}`}
            >
              {copyrightCaseLabel(notice, t)}
            </Link>
            <p className='text-sm text-muted-foreground'>
              {t('shared.counts.affectedPlacements', {
                count: notice.target_count,
                date: formatUtcDate(notice.accepted_at, uiLocale),
              })}
            </p>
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
          </li>
        ))}
      </ul>
      {notices.page_info.has_next_page && notices.page_info.end_cursor && (
        <Link
          className='inline-block underline'
          href={`/copyright/notices?after=${encodeURIComponent(notices.page_info.end_cursor)}`}
        >
          Load more accepted copyright notices
        </Link>
      )}
    </div>
  )
}
