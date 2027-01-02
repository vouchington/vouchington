import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getUserShares } from '@/lib/api/server/user-shares'
import { projectShares } from '@/lib/view-models/list-cards'
import { getUserProfile, GET_USER_PROFILE_WITH_BIO } from '@/lib/api/server/users'
import { generateUserSubpageMetadata } from '@/lib/users/user-subpage-metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createUserPathname } from '@/lib/links/entity-href'
import { isProfileOwner } from '@/lib/users/user-helpers'
import { SharedItems } from './shared-items'
import { FeedViewToggle } from '@/components/feed/feed-view-toggle'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { isInlineNewsReading } from '@/lib/preferences/news-reading-view'
import { readerPageSize } from '@/lib/reader-page-size'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ idOrUsername: string }> }) {
  return generateUserSubpageMetadata((await params).idOrUsername, 'shared.profile.shares')
}

export default async function SharedPage({
  params,
  searchParams,
}: {
  params: Promise<{ idOrUsername: string }>
  searchParams: Promise<Record<string, string | undefined>>
}) {
  const [{ idOrUsername }, sp] = await Promise.all([params, searchParams])
  const inline = isInlineNewsReading(sp)
  const limit = await readerPageSize(inline)
  const [page, profile, viewer, t, config] = await Promise.all([
    getUserShares(idOrUsername, sp.after, limit),
    getUserProfile(idOrUsername, GET_USER_PROFILE_WITH_BIO),
    getCurrentUser(),
    getTranslations(),
    getHackerNewsConfig(),
  ])
  if (!page || !profile) notFound()
  const owner = isProfileOwner(viewer, profile.user)
  const rss = `/rss/users/${profile.user.id}/shared`
  const { has_next_page, end_cursor } = page.page_info
  const nextPageHref =
    has_next_page && end_cursor
      ? {
          pathname: createUserPathname(idOrUsername, '/shared'),
          query: { after: end_cursor, ...(inline && { reading: 'inline' }) },
        }
      : null
  return (
    <section className='space-y-4'>
      <div className='flex items-center justify-between gap-2'>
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
        <div className='ms-auto'>
          <FeedViewToggle inline={inline} />
        </div>
      </div>
      <HackerNewsConfigProvider initialConfig={config}>
        <SharedItems
          page={projectShares(page, owner)}
          sharer={{
            id: profile.user.id,
            username: profile.user.username,
            account_type: profile.user.account_type,
          }}
          inline={inline}
          owner={owner}
          emptyMessage={t('extracted.communities.communityListItemsList.noItemsYet_2e5bdbbd')}
          nextPageHref={nextPageHref}
          nextPageLabel={t('extracted.admin.reportsClient.nextPage_c08ac736')}
        >
          <RssFeedItemModal searchParams={sp} />
        </SharedItems>
      </HackerNewsConfigProvider>
    </section>
  )
}
