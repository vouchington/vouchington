import { logger } from '@ts-shared/utils/logger'

/** Observe mode: the request goes on, so the reason it would be rejected is only logged. */
export function logInvalidClientInfo(path: string, error: unknown): void {
  if (process.env.NODE_ENV === 'test') return
  logger.warn('Invalid request client information observed', {
    event: 'invalid_request_client_info',
    path,
    reason: error instanceof Error ? error.message : 'unknown',
  })
}
