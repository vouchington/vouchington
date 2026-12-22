'use client'

import { createContext, useContext } from 'react'

export const TURNSTILE_ALWAYS_APPROVE_TOKEN = 'turnstile-always-approve'
export const TurnstileAlwaysApproveProvider = createContext(false)

export function useTurnstileAlwaysApprove(): boolean {
  return useContext(TurnstileAlwaysApproveProvider)
}
