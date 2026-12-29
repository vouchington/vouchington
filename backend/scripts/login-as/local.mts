import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import { resolveDatabaseConnectionString } from '@vouchington/postgres'
import { isLocalPostgresUrl } from '../local-database-url.mts'

export async function runLocal(env: NodeJS.ProcessEnv, start: () => Promise<void>): Promise<void> {
  // The pnpm wrapper sources the worktree environment. Check the invoking shell as well.
  for (const value of [
    env.NODE_ENV,
    env.ENVIRONMENT,
    env.LOGIN_AS_NODE_ENV,
    env.LOGIN_AS_ENVIRONMENT,
  ]) {
    if (isDeployedEnvironment({ ENVIRONMENT: value })) {
      throw new Error('login-as refuses staging and production.')
    }
  }
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required. Run source .env.')
  const targets = new Set([
    env.DATABASE_URL,
    resolveDatabaseConnectionString({
      DATABASE_URL: env.DATABASE_URL,
      DATABASE_HOST: env.DATABASE_HOST,
      DATABASE_NAME: env.DATABASE_NAME,
      DATABASE_USER: env.DATABASE_USER,
      DATABASE_PASSWORD: env.DATABASE_PASSWORD,
      DATABASE_SSLMODE: env.DATABASE_SSLMODE,
      DATABASE_PORT: env.DATABASE_PORT,
    }),
  ])
  if (env.READ_DATABASE_URL) targets.add(env.READ_DATABASE_URL)
  for (const target of targets) {
    const url = URL.parse(target)
    if (!url || !isLocalPostgresUrl(url))
      throw new Error('login-as requires local PostgreSQL connections.')
  }
  await start()
}
