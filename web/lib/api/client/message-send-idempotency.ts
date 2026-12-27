'use client'

import { AdmissionIdempotency } from '@vouchington/api-client'

type LatestSend = { text: string; idempotency: AdmissionIdempotency }

const latestSends = new Map<string, LatestSend>()

/**
 * Sends a message under a key that repeats only while the same text is sent again after a failure.
 * People send the same short text twice on purpose, so a conversation remembers its latest send
 * alone, and only in this page's memory. An older key could drop a message sent on purpose later.
 */
export function sendMessageOnce<T>(
  endpoint: string,
  text: string,
  send: (idempotencyKey: string) => Promise<T>,
): Promise<T> {
  let latest = latestSends.get(endpoint)
  if (latest?.text !== text) {
    latest = {
      text,
      idempotency: new AdmissionIdempotency(undefined, { storage: null, lockManager: null }),
    }
    latestSends.set(endpoint, latest)
  }
  return latest.idempotency.run({ endpoint, text }, send)
}
