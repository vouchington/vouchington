'use client'

import { useRecaptchaEnterprise } from '@vouchington/script-loader/recaptcha'
import { getRecaptchaSiteKey } from '@/lib/recaptcha-config'
import { useRuntimePublicConfig } from '@/lib/runtime-public-config-context'

type RecaptchaAction = 'create_post' | 'create_comment'

interface UseRecaptchaTokenReturn {
  /**
   * Resolves with a new token, or null when reCAPTCHA is not configured, slow or failing.
   * The backend treats a missing token as a skip.
   */
  execute: (action: RecaptchaAction) => Promise<string | null>
}

/** Content-creation requests send this token together with the Turnstile one. */
export function useRecaptchaToken(): UseRecaptchaTokenReturn {
  return useRecaptchaEnterprise({ siteKey: getRecaptchaSiteKey(useRuntimePublicConfig()) })
}
