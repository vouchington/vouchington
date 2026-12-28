import { getRssFeedItemFollowContext } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'

import { renderFollowContext } from './render-follow-context'
export default async function RssFeedItemFollowContext({ id }: { id: string }) {
  const [t, currentUser] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!currentUser) return null

  const context = await getRssFeedItemFollowContext(id)
  return renderFollowContext(context, t)
}
