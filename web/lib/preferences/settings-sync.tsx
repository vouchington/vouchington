'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { subscribeSettings } from './cross-tab'

export function SettingsSync() {
  const router = useRouter()
  useEffect(() => subscribeSettings(() => router.refresh()), [router])
  return null
}
