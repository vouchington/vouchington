'use client'

import { useAppleSignIn } from '@vouchington/script-loader/apple-sign-in'
import { useRuntimePublicConfig } from '@/lib/runtime-public-config-context'

export function useAppleAuth() {
  const { appleClientId } = useRuntimePublicConfig()
  return useAppleSignIn({
    clientId: appleClientId ?? '',
    callbackPath: '/auth/callback/apple',
  })
}
