import { onTestFinished } from 'vitest'
import { suspendTestUser, unsuspendTestUser } from './users-lifecycle.mts'

export async function suspendUserForTest(userId: string): Promise<void> {
  await suspendTestUser(userId)
  onTestFinished(() => unsuspendTestUser(userId))
}
