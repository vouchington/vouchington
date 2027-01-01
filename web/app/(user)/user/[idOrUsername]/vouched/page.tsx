import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getUserVouchedLinks } from '@/lib/api/server/user-shares'
import { generateUserSubpageMetadata } from '@/lib/users/user-subpage-metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createUserPathname } from '@/lib/links/entity-href'
import { ProfileVouches } from '@/components/web-search/profile-vouches'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ idOrUsername: string }> }) {
  return generateUserSubpageMetadata((await params).idOrUsername, 'shared.webSearch.vouch.list')
}

export default async function VouchedPage({
  params,
  searchParams,
}: {
  params: Promise<{ idOrUsername: string }>
  searchParams: Promise<{ after?: string }>
}) {
  const [{ idOrUsername }, { after }] = await Promise.all([params, searchParams])
  const [page, t] = await Promise.all([getUserVouchedLinks(idOrUsername, after), getTranslations()])
  if (!page) notFound()
  const pathname = createUserPathname(idOrUsername, '/vouched')
  const { has_next_page, end_cursor } = page.page_info
  return (
    <section className='min-w-0 space-y-4'>
      {!page.results.length && !has_next_page && (
        <p>{t('extracted.communities.communityListItemsList.noItemsYet_2e5bdbbd')}</p>
      )}
      <ProfileVouches
        authorId={page.author_id}
        rows={page.results}
        returnHref={pathname}
      />
      {has_next_page && end_cursor && (
        <Link href={{ pathname, query: { after: end_cursor } }}>
          {t('extracted.admin.reportsClient.nextPage_c08ac736')}
        </Link>
      )}
    </section>
  )
}
