import { requestLoginHref } from '@/lib/auth/request-login-href'
import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.messages.page.messages_04d7b483',
)

export default async function MessagesLayout({ children }: { children: ReactNode }) {
  const currentUser = await getCurrentUser()
  if (!currentUser) redirect(await requestLoginHref())

  return children
}
