import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { VouchedLinks } from '@/components/web-search/vouched-links'
import { getVouchedLinks } from '@/lib/api/server/web-search'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['urls/vouched'].title,
)

export default async function MyVouchedLinksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireCurrentUser()
  const params = await searchParams
  const query = typeof params.query === 'string' ? params.query.trim() : ''
  const sort = params.sort === 'oldest' ? 'oldest' : 'newest'
  const initialData = await getVouchedLinks({ query, sort })
  return (
    <div
      className='space-y-6'
      data-pw='my-urls-vouched-page'
    >
      <BookmarkPageHeader routeKey='urls/vouched' />
      <VouchedLinks
        key={JSON.stringify([query, sort])}
        initialData={initialData}
        query={query}
        sort={sort}
      />
    </div>
  )
}
