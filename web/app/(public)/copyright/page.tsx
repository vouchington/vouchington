import type { Metadata } from 'next'
import Link from 'next/link'
import { CopyrightStaffLinks } from '@/components/copyright/copyright-staff-links'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { getCopyrightJurisdictionAvailabilityServer } from '@/lib/api/server/copyright-notices'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

export const dynamic = 'force-dynamic'
export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'shared.pages.titles.copyright',
    descriptionKey: 'shared.pages.descriptions.copyright',
    path: '/copyright',
  })
}

export default async function CopyrightPage() {
  const t = await getTranslations()
  let euAvailable = false
  try {
    euAvailable = (await getCopyrightJurisdictionAvailabilityServer())
      .copyright_jurisdiction_availability.eu_dsa
  } catch {
    // The EU intake link is shown only when availability is confirmed.
  }
  return (
    <div className='max-w-3xl space-y-6'>
      <PathBreadcrumbs title={t('shared.pages.titles.copyright')} />
      <AdminPageHeader title={t('shared.pages.titles.copyright')} />
      <p>{t('shared.pages.copyright.process')}</p>
      <p>
        Signed-in members can see accepted case records and, when a signed-in member filed the
        notice, that member&apos;s public profile name and a link to their profile. We never show
        the legal name given in a notice. Case records do not show contact details, raw email,
        evidence, or agent analysis.
      </p>
      <p>
        Read{' '}
        <Link
          className='underline'
          href='/article/copyright-and-dmca'
        >
          {t('shared.pages.copyright.dmcaArticle')}
        </Link>{' '}
        for how the process works, and{' '}
        <Link
          className='underline'
          href='/article/copyright-complaints'
        >
          How copyright complaints work
        </Link>{' '}
        before you file a notice or counter-notice.
      </p>
      <div className='space-y-2'>
        <Link
          className='block underline'
          href='/copyright/designated-agent'
        >
          Designated agent status
        </Link>
        <Link
          className='block underline'
          href='/copyright/repeat-infringer-policy'
        >
          Repeat-infringer policy
        </Link>
        <Link
          className='block underline'
          href='/copyright/notices/new'
        >
          Submit a copyright notice
        </Link>
        <Link
          className='block underline'
          href='/copyright/counter-notice'
        >
          Counter-notice and restoration
        </Link>
        {euAvailable && (
          <Link
            className='block underline'
            href='/copyright/eu-notices/new'
          >
            Submit an EU copyright notice
          </Link>
        )}
        <CopyrightStaffLinks />
      </div>
    </div>
  )
}
