import { getTranslations } from '@/lib/i18n/get-translations'
export const dynamic = 'force-dynamic'
import type { Metadata } from 'next'
import { buildLoginHref } from '@/lib/auth/login-url'
import { notFound, redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getCommunity } from '@/lib/api/server'
import { getEvalWorkspace } from '@/lib/api/server/evals'
import { EvalWorkspace } from '@/components/evals/workspace'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createNoIndexMetadata } from '@/lib/seo/metadata'

async function loadAuthorizedCommunity(slug: string) {
  const user = await getCurrentUser()
  if (!user) return { kind: 'unauthenticated' as const }
  const data = await getCommunity(slug)
  if (
    !data ||
    data.membership?.removed_at ||
    !['owner', 'moderator'].includes(data.membership?.role ?? '')
  )
    return { kind: 'forbidden' as const }
  return { kind: 'authorized' as const, community: data.community }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const access = await loadAuthorizedCommunity(slug)
  if (access.kind !== 'authorized') return {}
  if (!(await getEvalWorkspace(access.community.id))) return {}
  return createNoIndexMetadata((await getTranslations())('evals.heading'))
}

export default async function ModeratorEvalsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const access = await loadAuthorizedCommunity(slug)
  if (access.kind === 'unauthenticated')
    redirect(
      buildLoginHref({
        next: `/communities/${encodeURIComponent(slug)}/settings/moderation/evals`,
      }),
    )
  if (access.kind === 'forbidden') notFound()
  const { community } = access
  const initial = await getEvalWorkspace(community.id)
  if (!initial) notFound()
  const t = await getTranslations()
  const path = `/communities/${community.slug}/settings/moderation/evals`
  return (
    <div className='space-y-4'>
      <Breadcrumbs
        items={buildBreadcrumbsForPath(path, {
          isAuthenticated: true,
          tail: [{ name: t('evals.title'), path }],
        })}
      />
      <h1 className='text-2xl font-semibold'>{t('evals.heading')}</h1>
      <p>{t('evals.community')}</p>
      <EvalWorkspace
        initial={initial}
        communityId={community.id}
      />
    </div>
  )
}
