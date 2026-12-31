import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getUserShares } from '@/lib/api/server/user-shares'
import { getUserProfile, GET_USER_PROFILE_WITH_BIO } from '@/lib/api/server/users'
import { generateUserSubpageMetadata } from '@/lib/users/user-subpage-metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createUserPathname } from '@/lib/links/entity-href'
import { isProfileOwner } from '@/lib/users/user-helpers'
import { DeleteShareButton } from './delete-share-button'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ idOrUsername: string }> }) {
  return generateUserSubpageMetadata((await params).idOrUsername, 'shared.profile.shares')
}

export default async function SharedPage({
  params,
  searchParams,
}: {
  params: Promise<{ idOrUsername: string }>
  searchParams: Promise<{ after?: string }>
}) {
  const [{ idOrUsername }, { after }] = await Promise.all([params, searchParams])
  const [page, profile, viewer, t] = await Promise.all([
    getUserShares(idOrUsername, after),
    getUserProfile(idOrUsername, GET_USER_PROFILE_WITH_BIO),
    getCurrentUser(),
    getTranslations(),
  ])
  if (!page || !profile) notFound()
  const owner = isProfileOwner(viewer, profile.user)
  const rss = `/rss/users/${profile.user.id}/shared`
  const { has_next_page, end_cursor } = page.page_info
  return (
    <section className='space-y-4'>
      {page.shares_visibility === 'everyone' && (
        <>
          <link
            rel='alternate'
            type='application/rss+xml'
            title={t('shared.profile.shares')}
            href={rss}
          />
          <a
            href={rss}
            className='underline'
          >
            {t('extracted.apiKeysManager.createApiKeyForm.rssFeed_8058db69')}
          </a>
        </>
      )}
      {page.results.length === 0 && (
        <p>{t('extracted.communities.communityListItemsList.noItemsYet_2e5bdbbd')}</p>
      )}
      {page.results.map(item => (
        <article
          key={item.id}
          className='space-y-2 rounded-md border p-4'
        >
          {item.note && <p className='whitespace-pre-wrap wrap-anywhere'>{item.note}</p>}
          <Link
            className='block font-medium underline'
            href={item.path}
          >
            {item.title}
          </Link>
          <time
            className='text-sm text-muted-foreground'
            dateTime={item.shared_at}
          >
            {item.shared_at.slice(0, 10)}
          </time>
          {owner && <DeleteShareButton id={item.id} />}
        </article>
      ))}
      {has_next_page && end_cursor && (
        <Link
          href={{
            pathname: createUserPathname(idOrUsername, '/shared'),
            query: { after: end_cursor },
          }}
        >
          {t('extracted.admin.reportsClient.nextPage_c08ac736')}
        </Link>
      )}
    </section>
  )
}
