'use client'

import { useFacebookSignIn } from '@vouchington/script-loader/facebook-sign-in'
import { useRuntimePublicConfig } from '@/lib/runtime-public-config-context'

export function useFacebookSDK() {
  const { facebookAppId } = useRuntimePublicConfig()
  return useFacebookSignIn({ appId: facebookAppId ?? '', version: 'v25.0' })
}
