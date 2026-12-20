import { sessionValkeyClient } from './clients.mts'

export function getValidSessionKey(sid: string): string {
  return `voucha:jwt-valid:${sid}`
}

export async function invalidateSessionValidity(ids: readonly string[]): Promise<void> {
  if (ids.length) await sessionValkeyClient.unlink(ids.map(getValidSessionKey))
}
