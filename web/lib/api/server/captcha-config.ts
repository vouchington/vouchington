import { createSharedRead } from '@/lib/shared-read'
import { serverApi } from './instance'

export type CaptchaConfigResponse = {
  always_approve: boolean
}

/** The answer is the same for every viewer, so renders share it. See `createSharedRead`. */
export const getCaptchaConfig = createSharedRead(() =>
  serverApi.get<CaptchaConfigResponse>('/api/v1/captcha-config', {
    headers: { Cookie: '', 'x-voucha-request-kind': 'global-config' },
  }),
)
