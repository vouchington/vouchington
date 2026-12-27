'use client'

import { useRef } from 'react'

/**
 * Adds under a key that repeats only while the same entry is sent again after a failure. Two equal
 * entries are allowed, so the key covers the latest attempt alone and goes away with the page: an
 * older key would answer a later, deliberate add with the first entry and store nothing.
 */
export function useAddOnce<Body, Added>(
  add: (body: Body, idempotencyKey: string) => Promise<Added>,
): (body: Body) => Promise<Added> {
  const latestRef = useRef<{ body: string; key: string } | null>(null)
  return async entry => {
    const body = JSON.stringify(entry)
    const attempt =
      latestRef.current?.body === body ? latestRef.current : { body, key: crypto.randomUUID() }
    latestRef.current = attempt
    const added = await add(entry, attempt.key)
    if (latestRef.current === attempt) latestRef.current = null
    return added
  }
}
