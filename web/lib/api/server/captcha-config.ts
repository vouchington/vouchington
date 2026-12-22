import { cache } from 'react'
import { serverApi } from './instance'

export type CaptchaConfigResponse = {
  always_approve: boolean
}

export const getCaptchaConfig = cache((): Promise<CaptchaConfigResponse> =>
  serverApi.get<CaptchaConfigResponse>('/api/v1/captcha-config'),
)
