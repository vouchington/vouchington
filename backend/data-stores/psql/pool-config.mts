import { getDeployEnvironment } from '@vouchington/utils/deploy-environment'

export { getPsqlPoolConfiguration } from '@vouchington/postgres'
export const admissionLeaseMax = 1

// Staging runs on a 1 GB database that allows about 80 connections, so each process keeps its
// pools small. A few connections stay open, because setting one up is slow there.
const STAGING_WORKER_POOLS = {
  PG_READ_POOL_MIN: '1',
  PG_READ_POOL_MAX: '4',
  PG_WRITE_POOL_MIN: '2',
  PG_WRITE_POOL_MAX: '4',
}
// The API has half a CPU, so one page load must not open many connections at once. Every read
// connection stays open: each holds its own prepared statement plans, and a new one plans them again.
const STAGING_API_POOLS = {
  PG_READ_POOL_MIN: '4',
  PG_READ_POOL_MAX: '4',
  PG_WRITE_POOL_MIN: '1',
  PG_WRITE_POOL_MAX: '3',
}

/**
 * The environment @vouchington/postgres reads its pool settings from. On staging the sizes above
 * replace any set outside the app, so the app is their only source. Elsewhere nothing changes.
 */
export function getPsqlPoolEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (getDeployEnvironment(env) !== 'staging') return env
  return { ...env, ...(env.WORKER_QUEUE_CLASS ? STAGING_WORKER_POOLS : STAGING_API_POOLS) }
}
