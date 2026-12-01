import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getCopyrightReviewQueue } from '@/lib/api/server/copyright-notices'
import { isModerationStaff } from '@/lib/auth/account-type'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { CopyrightStaffQueue } from '@/components/copyright/copyright-staff-queue'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createNoIndexMetadata } from '@/lib/seo/metadata'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  // The page 404s for non-staff; their tab title must not name the staff route.
  if (!isModerationStaff(await getCurrentUser())) return {}
  return createNoIndexMetadata('Copyright Review Queue | Staff')
}

export default async function CopyrightReviewQueuePage() {
  const currentUser = await requireCurrentUser()
  if (!isModerationStaff(currentUser)) {
    notFound()
  }
  const data = await getCopyrightReviewQueue()
  const breadcrumbItems = buildBreadcrumbsForPath('/copyright/review-queue', {
    isAuthenticated: true,
    userRoles: currentUser.roles,
    tail: [{ name: 'Copyright review queue', path: '/copyright/review-queue' }],
  })
  return (
    <>
      <Breadcrumbs items={breadcrumbItems} />
      <div className='mt-4 space-y-4'>
        <AdminPageHeader
          title='Copyright review queue'
          description='Review copyright intake, provisional actions, EU and UK notices, and complaints with the private staff tools.'
        />
        <CopyrightStaffQueue
          canAdminister={currentUser.roles.includes('administrator')}
          data={data}
        />
      </div>
    </>
  )
}
