import { EmbeddingCalibration } from '@/components/evals/embedding-calibration'
export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { requireAdmin } from '@/lib/auth/require-admin'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { AdminPageHeader } from '@/components/admin/admin-page-header'
import { getEvalWorkspace } from '@/lib/api/server/evals'
import { EvalWorkspace } from '@/components/evals/workspace'

export default async function AdminEvalsPage() {
  await requireAdmin()
  const initial = await getEvalWorkspace()
  if (!initial) notFound()
  const path = '/admin/evals'
  return (
    <div className='space-y-5'>
      <Breadcrumbs
        items={buildBreadcrumbsForPath(path, {
          isAuthenticated: true,
          userRoles: ['administrator'],
          tail: [{ name: 'Evaluations', path }],
        })}
      />
      <AdminPageHeader
        title='Classifier evaluations'
        description='Test a prompt against labeled examples before changing it in production.'
      />
      {initial.enabled && <EmbeddingCalibration />}
      <EvalWorkspace initial={initial} />
    </div>
  )
}
