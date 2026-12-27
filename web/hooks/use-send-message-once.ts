'use client'

import { useCallback, useRef } from 'react'

/**
 * Sends a message under a key that repeats only while the same text is sent again after a failure.
 * The key lives as long as the compose form. People send the same short text twice on purpose, so
 * a key that outlived the form, or the latest text, could drop a message sent on purpose later.
 */
export function useSendMessageOnce() {
  const failedSendRef = useRef<{ text: string; idempotencyKey: string } | null>(null)

  return useCallback(
    async <T>(text: string, send: (idempotencyKey: string) => Promise<T>): Promise<T> => {
      const idempotencyKey =
        failedSendRef.current?.text === text
          ? failedSendRef.current.idempotencyKey
          : crypto.randomUUID()
      failedSendRef.current = { text, idempotencyKey }
      const result = await send(idempotencyKey)
      failedSendRef.current = null
      return result
    },
    [],
  )
}
