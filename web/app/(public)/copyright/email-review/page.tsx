import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { CopyrightEmailReview } from '@/components/copyright/copyright-email-review'
import { isModerationStaff } from '@/lib/auth/account-type'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getCopyrightEmailIntakeReviewQueue } from '@/lib/api/server/copyright-notices'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createNoIndexMetadata } from '@/lib/seo/metadata'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  // The page 404s for non-staff; their tab title must not name the staff route.
  if (!isModerationStaff(await getCurrentUser())) return {}
  return createNoIndexMetadata('Copyright Email Review | Staff')
}

export default async function CopyrightEmailReviewPage() {
  const currentUser = await requireCurrentUser()
  if (!isModerationStaff(currentUser)) {
    notFound()
  }
  const data = await getCopyrightEmailIntakeReviewQueue()
  const breadcrumbItems = buildBreadcrumbsForPath('/copyright/email-review', {
    isAuthenticated: true,
    userRoles: currentUser.roles,
    tail: [{ name: 'Copyright email review', path: '/copyright/email-review' }],
  })
  return (
    <>
      <Breadcrumbs items={breadcrumbItems} />
      <div className='mt-4'>
        <CopyrightEmailReview data={data} />
      </div>
    </>
  )
}
