'use client'

import { useGoogleSignIn } from '@vouchington/script-loader/google-sign-in'
import { useRuntimePublicConfig } from '@/lib/runtime-public-config-context'

export function useGoogleAuth() {
  const { googleClientId } = useRuntimePublicConfig()
  return useGoogleSignIn({ clientId: googleClientId ?? '' })
}
