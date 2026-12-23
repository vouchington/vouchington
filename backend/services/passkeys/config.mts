import createHttpError from 'http-errors'

export const RP_NAME = 'Vouchington'

/** The RP ID is the hostname of the request's trusted expected origin: no scheme, no port. */
export function getRpId(expectedOrigin: string): string {
  try {
    return new URL(expectedOrigin).hostname
  } catch (err) {
    throw createHttpError(400, 'Invalid host', { cause: err })
  }
}
