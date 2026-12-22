import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { bookmarkRouteConfigData } from '@/lib/bookmark-route-config-data'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { BookmarkPageHeader } from '@/components/my/bookmark-page-header'
import { UserHostnameRelationRoute } from '@/components/users/user-relation-route-pages'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  bookmarkRouteConfigData['domains/blocked'].title,
)

export default async function MyDomainsBlockedPage() {
  const currentUser = await requireCurrentUser()
  return (
    <div
      className='space-y-6'
      data-pw='my-domains-blocked-page'
    >
      <BookmarkPageHeader routeKey='domains/blocked' />
      <UserHostnameRelationRoute
        idOrUsername={currentUser.id}
        listType='blocked'
      />
    </div>
  )
}
