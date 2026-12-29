import { inject } from 'vitest'

export function getGcsEmulatorEndpoint(): string {
  const endpoint = process.versions.bun
    ? process.env.BUN_TEST_GCS_ENDPOINT
    : inject('gcsEmulator')?.endpoint
  if (!endpoint) throw new Error('Missing GCS emulator endpoint')
  return endpoint
}
