import { resolveDatabaseConnectionString } from '@vouchington/postgres'
import { isLocalPostgresUrl } from '../local-database-url.mts'

const STRIPE_LISTEN_ARGS = ['listen', '--format', 'JSON', '--color', 'off'] as const

/**
 * `pnpm run stripe:listen -- --events x` forwards the literal `--` to the script, which the Stripe
 * CLI would read as the end of its flags, so one leading separator is dropped.
 */
export function stripeListenExtraArgs(argv: readonly string[]): string[] {
  return argv[0] === '--' ? argv.slice(1) : [...argv]
}

/**
 * Refuses to run when targeting staging, production, or any non-local PostgreSQL connection.
 */
export function assertLocalStripeListenEnv(env: NodeJS.ProcessEnv): void {
  for (const key of ['NODE_ENV', 'ENVIRONMENT'] as const) {
    const value = env[key]
    if (value === 'production' || value === 'staging') {
      throw new Error(`stripe:listen must not run when ${key}=${value}.`)
    }
  }

  const {
    DATABASE_HOST,
    DATABASE_NAME,
    DATABASE_PASSWORD,
    DATABASE_PORT,
    DATABASE_SSLMODE,
    DATABASE_URL,
    DATABASE_USER,
    READ_DATABASE_URL,
  } = env
  if (!DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. Run: source .env')
  }

  const writeTarget = resolveDatabaseConnectionString({
    DATABASE_HOST,
    DATABASE_NAME,
    DATABASE_PASSWORD,
    DATABASE_PORT,
    DATABASE_SSLMODE,
    DATABASE_URL,
    DATABASE_USER,
  })
  assertLocalPostgresTarget(writeTarget, 'write')
  if (READ_DATABASE_URL) assertLocalPostgresTarget(READ_DATABASE_URL, 'read')
}

function assertLocalPostgresTarget(databaseUrl: string, role: 'write' | 'read'): void {
  const parsed = URL.parse(databaseUrl)
  if (!parsed) {
    throw new Error(`The PostgreSQL ${role} connection URL is invalid.`)
  }
  if (!isLocalPostgresUrl(parsed)) {
    throw new Error(
      `stripe:listen requires a local PostgreSQL ${role} target (got host "${parsed.hostname}").`,
    )
  }
}

/**
 * Validates the environment and builds the Stripe CLI launch: the checkout key is handed to the CLI
 * as STRIPE_API_KEY so it listens on the same account checkout uses, not on whichever account its
 * own `stripe login` profile points at.
 */
export function prepareStripeListen(
  env: NodeJS.ProcessEnv,
  extraArgs: readonly string[],
): { args: string[]; env: NodeJS.ProcessEnv } {
  assertLocalStripeListenEnv(env)

  const secretKey = env.STRIPE_SECRET_KEY
  if (!secretKey) {
    throw new Error('STRIPE_SECRET_KEY is not set. Run: source .env')
  }
  if (/^(sk|rk)_live_/.test(secretKey)) {
    throw new Error('stripe:listen requires a Stripe sandbox STRIPE_SECRET_KEY, not a live key.')
  }
  if (extraArgs.some(arg => arg === '--live' || arg.startsWith('--live='))) {
    throw new Error('stripe:listen only receives Stripe sandbox events; --live is not allowed.')
  }

  return {
    args: [...STRIPE_LISTEN_ARGS, ...extraArgs],
    env: { ...env, STRIPE_API_KEY: secretKey },
  }
}
