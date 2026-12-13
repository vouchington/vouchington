export const dynamic = 'force-dynamic'
import { buildLoginHref } from '@/lib/auth/login-url'
import { notFound, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getCommunity } from '@/lib/api/server'
import { getCommunityClassifierSlot } from '@/lib/api/server/community-automod'
import { getEvalWorkspace } from '@/lib/api/server/evals'
import { EvalWorkspace } from '@/components/evals/workspace'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'

export default async function ModeratorEvalsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const user = await getCurrentUser()
  if (!user)
    redirect(
      buildLoginHref({
        next: `/communities/${encodeURIComponent(slug)}/settings/moderation/evals`,
      }),
    )
  const data = await getCommunity(slug)
  if (
    !data ||
    data.membership?.removed_at ||
    !['owner', 'moderator'].includes(data.membership?.role ?? '')
  )
    notFound()
  const { community } = data
  const slot = await getCommunityClassifierSlot(community.id)
  if (!slot.personal_evals_enabled) notFound()
  const initial = await getEvalWorkspace(community.id)
  if (!initial) notFound()
  const path = `/communities/${community.slug}/settings/moderation/evals`
  return (
    <div className='space-y-4'>
      <Breadcrumbs
        items={buildBreadcrumbsForPath(path, {
          isAuthenticated: true,
          tail: [{ name: 'Evaluations', path }],
        })}
      />
      <h1 className='text-2xl font-semibold'>Classifier evaluations</h1>
      <p>Test moderation rules against examples from this community.</p>
      <EvalWorkspace
        initial={initial}
        communityId={community.id}
      />
    </div>
  )
}
