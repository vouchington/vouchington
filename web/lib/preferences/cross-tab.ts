'use client'

import { useEffect } from 'react'
import { openBroadcastChannel } from '@/lib/broadcast-channel'
import { getPreference } from './storage'

export function subscribePreference(key: string, apply: (value: string) => void) {
  function receive(event: StorageEvent) {
    if (event.key !== key || event.newValue === null) return
    try {
      if (event.storageArea && event.storageArea !== window.localStorage) return
    } catch {
      // Restricted contexts can throw on access to window.localStorage itself.
      return
    }
    // A later write or removal may have overtaken this queued event.
    const value = getPreference(key)
    if (value !== undefined) apply(value)
  }
  window.addEventListener('storage', receive)
  return () => window.removeEventListener('storage', receive)
}

export function usePreferenceEvents<T extends string>(
  key: string,
  valid: (value: string) => value is T,
  apply: (value: T) => void,
) {
  useEffect(
    () =>
      subscribePreference(key, value => {
        if (valid(value)) apply(value)
      }),
    [key, valid, apply],
  )
}

// Use the same endpoint for sending and receiving. BroadcastChannel excludes
// the sender. Only successful mutations publish, never refreshed server props.
let channel: BroadcastChannel | null = null

export function subscribeSettings(refresh: () => void) {
  const endpoint = openBroadcastChannel('voucha-settings')
  channel = endpoint
  function receive({ data }: MessageEvent<unknown>) {
    if (typeof data !== 'object' || data === null || !('kind' in data) || !('value' in data)) return
    if ((data.kind === 'settings' || data.kind === 'auth') && data.value === 'changed') refresh()
  }
  endpoint?.addEventListener('message', receive)
  return () => {
    if (channel === endpoint) channel = null
    endpoint?.close()
  }
}

export function broadcastChange(kind: 'settings' | 'auth') {
  // The receiving tab resolves its own server-rendered catalog and user.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel is same-origin.
  channel?.postMessage({ kind, value: 'changed' })
}
