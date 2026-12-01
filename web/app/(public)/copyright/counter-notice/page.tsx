import { createPageMetadata } from '@/lib/seo/metadata'
import Link from 'next/link'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
export const dynamic = 'force-dynamic'
export const metadata = createPageMetadata({
  title: 'Counter-notice and restoration',
  path: '/copyright/counter-notice',
})
export default function CounterNoticePage() {
  return (
    <div className='max-w-3xl space-y-4'>
      <AdminPageHeader title='Counter-notice and restoration' />
      <p>
        If your hosted material was removed by mistake or misidentification, you may submit a
        statutory counter-notice after the program is active. It requires your contact information,
        a good-faith statement under penalty of perjury, consent to federal jurisdiction, consent to
        service of process, and an electronic signature.
      </p>
      <p>
        After a valid counter-notice is forwarded, restoration follows the statutory timing unless a
        qualifying court or Copyright Claims Board notice prevents it. Read{' '}
        <Link
          className='underline'
          href='/article/copyright-complaints'
        >
          How copyright complaints work
        </Link>{' '}
        for the full timeline and your options.
      </p>
      <Link
        className='underline'
        href='/copyright'
      >
        Copyright policy
      </Link>
    </div>
  )
}
