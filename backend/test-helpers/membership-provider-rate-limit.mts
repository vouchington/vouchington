import { Worker } from 'glide-mq'
import { throwRateLimited } from '@vouchington/queue-errors'

/** The error a provider call raises when the provider asks the worker to slow down. */
export function providerRateLimitSignal(): unknown {
  try {
    return throwRateLimited(2_000, new Error('provider rate limit'), {
      RateLimitError: Worker.RateLimitError,
    })
  } catch (err) {
    return err
  }
}
