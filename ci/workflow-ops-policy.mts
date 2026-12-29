const pgvectorImagePattern = /ghcr\.io\/vouchington\/dependency-pgvector:[^\s'"\\)]+/g
const pgvectorDigestPinnedPattern =
  /^ghcr\.io\/vouchington\/dependency-pgvector:[\w.-]+@sha256:[0-9a-f]{64}$/u
const postgresMaxConnectionsArg = '-c max_connections=300'
const requiredPostgresInitdbArgs = `${postgresMaxConnectionsArg} -c log_min_messages=log`
const explainAnalyzePostgresInitdbArgs = `${requiredPostgresInitdbArgs} -c work_mem=32MB`
const backendUnitPostgresInitdbArgs =
  `${postgresMaxConnectionsArg} -c log_min_messages=error -c autovacuum_naptime=1s` +
  ' -c autovacuum_analyze_threshold=0 -c autovacuum_analyze_scale_factor=0' +
  ' -c log_lock_waits=on -c log_min_error_statement=error' +
  ' -c log_line_prefix=%m_pid%p_app%a_xid%x_'
const requiredDockerInitdbArgs = `POSTGRES_INITDB_ARGS="${requiredPostgresInitdbArgs}"`

export type OpsWorkflowStep = {
  'continue-on-error'?: boolean
  'timeout-minutes'?: number
  name?: string
  id?: string
  if?: string | boolean
  run?: string
  uses?: string
  env?: Record<string, unknown>
  with?: Record<string, unknown>
}

export type OpsWorkflowJob = {
  env?: Record<string, unknown>
  'runs-on'?: string | string[]
  needs?: string | string[]
  if?: string
  outputs?: Record<string, string>
  permissions?: Record<string, string>
  steps?: OpsWorkflowStep[]
  secrets?: string | Record<string, unknown>
  with?: Record<string, unknown>
  services?: Record<
    string,
    { env?: Record<string, string>; image?: unknown; options?: string; ports?: unknown[] }
  >
}

export type OpsWorkflow = {
  env?: Record<string, unknown>
  runs?: { steps?: OpsWorkflowStep[] }
  name?: string
  on?: unknown
  permissions?: Record<string, string>
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean }
  jobs?: Record<string, OpsWorkflowJob>
}

export type WorkflowSources = Readonly<Record<string, string>>
export type WorkflowDocuments = Readonly<Record<string, OpsWorkflow>>
export type CiPathFilters = Readonly<Record<string, readonly string[]>>

/** Enforce the repository-wide postgres workflow image and service settings. */
export function postgresWorkflowPolicyViolations(
  sources: WorkflowSources,
  workflows: WorkflowDocuments,
): string[] {
  const violations: string[] = []
  const references = Object.entries(sources).flatMap(([path, source]) =>
    path.startsWith('.github/workflows/')
      ? [...source.matchAll(pgvectorImagePattern)].map(([reference]) => reference)
      : [],
  )
  if (references.length === 0) violations.push('No workflow pgvector image references found')
  for (const reference of references) {
    if (!pgvectorDigestPinnedPattern.test(reference))
      violations.push(`Postgres workflow image is not digest pinned: ${reference}`)
  }
  if (new Set(references).size !== 1)
    violations.push(
      `Postgres workflow images must use one digest-pinned reference; found ${references.length}`,
    )

  const postgresServices = Object.entries(workflows).flatMap(([path, workflow]) =>
    Object.entries(workflow.jobs ?? {}).flatMap(([jobName, job]) =>
      job.services?.postgres
        ? [{ path, jobName, initdbArgs: job.services.postgres.env?.POSTGRES_INITDB_ARGS }]
        : [],
    ),
  )
  if (postgresServices.length === 0) violations.push('No postgres workflow services found')
  for (const service of postgresServices) {
    const fileName = service.path.split('/').at(-1)
    const expected =
      fileName === 'explain-analyze.yml'
        ? explainAnalyzePostgresInitdbArgs
        : fileName === 'tests-backend-unit.yml' && service.jobName === 'backend-tests'
          ? backendUnitPostgresInitdbArgs
          : requiredPostgresInitdbArgs
    if (service.initdbArgs !== expected)
      violations.push(
        `${service.path}#${service.jobName} POSTGRES_INITDB_ARGS must equal ${expected}`,
      )
  }
  const smokeWorkflow = sources['.github/workflows/initialize-smoke-test.yml']
  if (
    !smokeWorkflow?.includes(
      'run: source .github/workflows/initialize-smoke-test/prepare-postgres.sh',
    )
  ) {
    violations.push(
      '.github/workflows/initialize-smoke-test.yml must run the shared Docker postgres preparation script',
    )
  }
  const smokePostgresScript = sources['.github/workflows/initialize-smoke-test/prepare-postgres.sh']
  if (!smokePostgresScript?.includes(requiredDockerInitdbArgs))
    violations.push(
      '.github/workflows/initialize-smoke-test/prepare-postgres.sh must use the shared Docker postgres settings',
    )
  return violations
}
