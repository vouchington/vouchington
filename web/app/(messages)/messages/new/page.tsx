import { notFound } from 'next/navigation'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { NewMessageClient } from './new-message-client'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.navigation.derivePageShortcuts.newMessage_8e51a80a',
)

export default async function NewMessagePage() {
  const currentUser = await getCurrentUser()
  if (!currentUser) notFound()

  return <NewMessageClient currentUserId={currentUser.id} />
}
