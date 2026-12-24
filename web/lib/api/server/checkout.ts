import * as Sentry from '@sentry/nextjs'
import { redirect } from 'next/navigation'
import { ApiError } from '@vouchington/api-client'
import { requestLoginHref } from '@/lib/auth/request-login-href'
import type { MembershipResponseBody } from '@/types/api-responses'
import { serverApi } from './instance'

export interface CheckoutPageProps {
  searchParams: Promise<{ checkout?: string | string[]; session_id?: string | string[] }>
}

export async function confirmCheckout(
  flow: 'membership' | 'identity',
  searchParams: CheckoutPageProps['searchParams'],
) {
  const { checkout, session_id } = await searchParams
  if (checkout !== 'success' || typeof session_id !== 'string' || !session_id) return null
  try {
    const result = await serverApi.post<{ pending: boolean; overview?: MembershipResponseBody }>(
      '/api/v1/my/checkout-confirmation',
      {
        flow,
        session_id,
      },
    )
    return { ...result, failed: false }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) redirect(await requestLoginHref())
    if (!(err instanceof ApiError) || err.status >= 500 || err.status === 408 || err.status === 0)
      Sentry.captureException(err, { tags: { flow } })
    return { failed: true, pending: true, overview: undefined }
  }
}
