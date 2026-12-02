import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import type { EmailAuthenticationScope } from './email-authentication-scope.mts'

/**
 * Local development has no inbox for email codes, so a developer or agent could not finish email
 * sign-in or the "Confirm it's you" step. Print the code to the backend log there. Never runs in
 * tests or on a deployed environment, where the code would reach a shared log store.
 */
export function logLocalDevelopmentEmailCode(
  purpose: EmailAuthenticationScope['purpose'],
  token: string,
): void {
  if (process.env.NODE_ENV !== 'development' || isDeployedEnvironment()) return
  console.info(`[local dev] email ${purpose} code: ${token}`)
}
