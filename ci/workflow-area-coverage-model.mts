export type Step = {
  env?: Record<string, unknown>
  id?: string
  if?: string
  run?: string
  uses?: string
  with?: Record<string, unknown>
}
export type Job = {
  if?: string
  needs?: string | string[]
  permissions?: Record<string, string>
  steps?: Step[]
  uses?: string
  with?: Record<string, unknown>
}
export type Workflow = { jobs?: Record<string, Job> }
export type Documents = Readonly<Record<string, Workflow>>
export const areaCoverageWorkflow = './.github/workflows/ci-area-coverage.yml'
export const resultGateAction =
  'vouchington/vouchington-tooling/.github/actions/ci-required-result-gate@'
export const needsOf = (job: Job): string[] => [job.needs ?? []].flat()
export const clausesOf = (condition = ''): string[] =>
  condition.split('&&').map(clause => clause.trim())
export const stepsOf = (workflow: Workflow | undefined): Step[] =>
  Object.values(workflow?.jobs ?? {}).flatMap(job => job.steps ?? [])
export const fullLcovUploads = (workflow: Workflow | undefined): Step[] =>
  stepsOf(workflow).filter(step =>
    step.uses?.startsWith('vouchington/vouchington-tooling/.github/actions/upload-full-lcov@'),
  )
export const calledWorkflow = (documents: Documents, job: Job): Workflow | undefined =>
  job.uses?.startsWith('./.github/workflows/') ? documents[job.uses.slice(2)] : undefined
