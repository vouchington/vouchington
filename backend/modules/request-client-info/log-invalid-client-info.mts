import { logger } from '@ts-shared/utils/logger'

/** Logs why client information failed validation, whether the request then goes on or is rejected. */
export function logInvalidClientInfo(path: string, error: unknown): void {
  if (process.env.NODE_ENV === 'test') return
  logger.warn('Invalid request client information observed', {
    event: 'invalid_request_client_info',
    path,
    reason: error instanceof Error ? error.message : 'unknown',
  })
}
