'use client'

import {
  useTurnstile,
  type UseTurnstileOptions,
  type UseTurnstileReturn,
} from '@vouchington/script-loader/turnstile'
import { toTurnstileAction } from '@ts-shared/utils/turnstile-action'

interface UseTurnstileActionOptions extends Omit<UseTurnstileOptions, 'action'> {
  /** The backend checks the token against this same tag. */
  actionTag: string
}

export function useTurnstileAction({
  actionTag,
  ...options
}: UseTurnstileActionOptions): UseTurnstileReturn {
  return useTurnstile({ ...options, action: toTurnstileAction(actionTag) })
}
