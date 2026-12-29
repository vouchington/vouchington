import type { AwsEmulatorConnection } from '@vouchington/aws/testing'
import { inject } from 'vitest'

// Bun has no provided context. Its parent passes the same connection to each test worker.
export function testAwsConnection() {
  return process.versions.bun
    ? (JSON.parse(process.env.BUN_TEST_AWS_EMULATOR ?? 'null') as AwsEmulatorConnection | null)
    : inject('awsEmulator')
}
