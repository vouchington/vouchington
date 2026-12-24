import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getMyNotifications, getMyWebPushSubscriptions } from '@/lib/api/server'
import { NotificationsPage } from '@/components/notifications/notifications-page'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata('nav.notifications')

export default async function MyNotificationsPage() {
  const [t, notifications, subscriptions, currentUser] = await Promise.all([
    getTranslations(),
    getMyNotifications(),
    getMyWebPushSubscriptions(),
    getCurrentUser(),
  ])
  if (!currentUser) return null
  const breadcrumbs = buildBreadcrumbsForPath('/my/notifications', {
    isAuthenticated: !!currentUser,
    tail: [
      {
        name: t('extracted.intents.productCommunication.notifications_78801183'),
        path: '/my/notifications',
      },
    ],
  })

  return (
    <>
      <Breadcrumbs items={breadcrumbs} />
      <NotificationsPage
        userId={currentUser.id}
        initialNotifications={notifications}
        initialSubscriptions={subscriptions}
      />
    </>
  )
}
