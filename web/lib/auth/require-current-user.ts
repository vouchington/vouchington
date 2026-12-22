import { requestLoginHref } from '@/lib/auth/request-login-href'
import { redirect } from 'next/navigation'
import { getCurrentUser } from './get-current-user'
import type { User } from '@/types/user'

export async function requireCurrentUser(): Promise<User> {
  const currentUser = await getCurrentUser()
  if (!currentUser) redirect(await requestLoginHref())
  return currentUser
}
