'use client'

import { AdmissionIdempotency } from '@vouchington/api-client'

// People send the same short text twice on purpose, so an unsettled send keeps its key only in
// this page's memory. A key that survived a reload could drop a message sent on purpose later.
export const messageSendIdempotency = new AdmissionIdempotency(undefined, {
  storage: null,
  lockManager: null,
})
