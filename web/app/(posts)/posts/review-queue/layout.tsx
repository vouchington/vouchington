import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { isModerationStaff } from '@/lib/auth/account-type'

export const dynamic = 'force-dynamic'

export default async function ReviewQueueAdminLayout({ children }: { children: ReactNode }) {
  if (!isModerationStaff(await getCurrentUser())) redirect('/')
  return children
}
