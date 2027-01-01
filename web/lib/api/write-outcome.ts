import { ApiError } from '@vouchington/api-client'

// A network error or gateway failure may arrive after the write committed.
export function mayHaveCommitted(error: unknown) {
  return !(error instanceof ApiError && error.status >= 400 && error.status < 500)
}
