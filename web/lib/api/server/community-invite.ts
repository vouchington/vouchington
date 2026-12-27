import * as Sentry from '@sentry/nextjs'
import { redirect } from 'next/navigation'
import { ApiError } from '@vouchington/api-client'
import { requestLoginHref } from '@/lib/auth/request-login-href'
import { serverApi } from './instance'

export async function previewCommunityInvite(token: string) {
  try {
    return await serverApi.post<{ name: string | null }>('/api/v1/communities/invite-previews', {
      token,
    })
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) redirect(await requestLoginHref())
    if (!(err instanceof ApiError) || err.status >= 500 || err.status === 408 || err.status === 0)
      Sentry.captureException(err, { tags: { flow: 'community-invite-preview' } })
    return { name: null }
  }
}
