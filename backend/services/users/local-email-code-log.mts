import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import type { EmailAuthenticationScope } from './email-authentication-scope.mts'

export type LocalEmailCodePurpose = EmailAuthenticationScope['purpose'] | 'email_verification'

/**
 * Local development has no inbox for email codes, so a developer or agent could not finish email
 * sign-in, the "Confirm it's you" step, or adding an email address. Print the code to the backend
 * log there. Never runs in tests or on a deployed environment, where the code would reach a shared
 * log store.
 */
export function logLocalDevelopmentEmailCode(purpose: LocalEmailCodePurpose, token: string): void {
  if (process.env.NODE_ENV !== 'development' || isDeployedEnvironment()) return
  console.info(`[local dev] email ${purpose} code: ${token}`)
}
