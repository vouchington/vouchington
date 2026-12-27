'use client'

import { AdmissionIdempotency } from '@vouchington/api-client'

// People list two of the same card on purpose, so an add that got no answer keeps its key only in
// this page's memory. After a reload the list shows what was saved, and an add is a new one.
export const listEntryIdempotency = new AdmissionIdempotency(undefined, {
  storage: null,
  lockManager: null,
})
