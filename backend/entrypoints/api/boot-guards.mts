import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import { logger } from '@ts-shared/utils/logger'

// serve.mts's fatal boot guards. serve.mts itself cannot be
// imported in a test (importing it starts a real HTTP server and registers process-exit
// side effects), so the testable core of that logic lives here: exercise it directly with
// ENVIRONMENT='staging' to prove the guards still fire on a deployed-but-not-production environment, not only on
// ENVIRONMENT='production'.

/**
 * True when a deployed (staging or production) process is about to boot with a Cloudflare
 * Turnstile *test* secret (always-pass, always-fail, token-already-spent) instead of a real one.
 */
export function shouldRejectTurnstileTestSecret(
  turnstileSecretKey: string,
  isTestSecretKey: (secret: string) => boolean,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return isDeployedEnvironment(env) && isTestSecretKey(turnstileSecretKey)
}

/**
 * True when a deployed (staging or production) process is about to boot with
 * SKIP_CAPTCHA_VERIFICATION=true, which would let bots bypass CAPTCHA on every protected
 * endpoint.
 */
export function shouldRejectSkipCaptchaVerification(env: NodeJS.ProcessEnv = process.env): boolean {
  return isDeployedEnvironment(env) && env.SKIP_CAPTCHA_VERIFICATION === 'true'
}

export function shouldRejectPlaywrightTest(env: NodeJS.ProcessEnv = process.env): boolean {
  return isDeployedEnvironment(env) && env.PLAYWRIGHT_TEST === 'true'
}

/** Logs each unsafe CAPTCHA setting of a deployed API process and asks the process to exit. */
export function enforceCaptchaBootGuards({
  turnstileSecretKey,
  isTestSecretKey,
  exitWithFailure,
  env = process.env,
}: {
  turnstileSecretKey: string
  isTestSecretKey: (secret: string) => boolean
  exitWithFailure: () => void
  env?: NodeJS.ProcessEnv
}): void {
  // On a deployed environment (staging or production), the Turnstile secret must be a real key,
  // never any of Cloudflare's public test secrets (always-pass, always-fail, token-already-spent).
  // Dev/test fall back to the always-pass test secret automatically (see @services/captcha).
  if (shouldRejectTurnstileTestSecret(turnstileSecretKey, isTestSecretKey, env)) {
    logger.error(
      'FATAL: CLOUDFLARE_TURNSTILE_SECRET_KEY is unset, blank, or a public Cloudflare test secret on a deployed environment. Set a real Cloudflare Turnstile secret key.',
    )
    exitWithFailure()
  }

  // SKIP_CAPTCHA_VERIFICATION disables Turnstile verification for tests/integration. It must never
  // be set on a deployed environment, where it would let bots bypass CAPTCHA on every protected
  // endpoint.
  if (shouldRejectSkipCaptchaVerification(env)) {
    logger.error(
      'FATAL: SKIP_CAPTCHA_VERIFICATION must not be set on a deployed environment. Unset it to enforce Turnstile verification.',
    )
    exitWithFailure()
  }
}
