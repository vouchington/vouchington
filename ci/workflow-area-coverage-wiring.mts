import { isDeepStrictEqual } from 'node:util'
import {
  areaCoverageWorkflow,
  calledWorkflow,
  clausesOf,
  fullLcovUploads,
  needsOf,
  resultGateAction,
  type Documents,
} from './workflow-area-coverage-model.mts'

const pullRequestClause = "github.event_name == 'pull_request'"
const publishCoverageExpression = `\${{ ${pullRequestClause} }}`

export function areaWiringViolations(documents: Documents): string[] {
  const areas = Object.entries(documents).flatMap(([path, document]) => {
    const jobs = document.jobs ?? {}
    if (!Object.values(jobs).some(job => job.uses === areaCoverageWorkflow)) return []
    const workflow = path.replace(/^\.github\/workflows\//, '').replace(/\.yml$/, '')
    return workflow === 'backend-web'
      ? [
          { area: 'backend', jobs, shared: true },
          { area: 'web', jobs, shared: true },
        ]
      : [{ area: workflow, jobs, shared: false }]
  })
  const violations: string[] = []
  const check = (valid: boolean, label: string): void => {
    if (!valid) violations.push(label)
  }
  check(
    isDeepStrictEqual(areas.map(({ area }) => area).toSorted(), [
      'backend',
      'cloudflare-worker',
      'lambdas',
      'tooling',
      'web',
    ]),
    'areas: discover exactly backend, cloudflare-worker, lambdas, tooling, web',
  )
  for (const { area, jobs, shared } of areas) {
    const coverageCalls = Object.entries(jobs).filter(
      ([id, job]) =>
        job.uses === areaCoverageWorkflow &&
        (!shared || id === (area === 'backend' ? 'coverage' : 'web-coverage')),
    )
    check(coverageCalls.length === 1, `${area}: exactly one area coverage caller`)
    if (coverageCalls.length !== 1) continue
    const [coverageId, coverage] = coverageCalls[0]!
    const producers = Object.entries(jobs).filter(([, job]) =>
      fullLcovUploads(calledWorkflow(documents, job)).some(
        upload => !shared || String(upload.with?.suite).startsWith(`${area}-`),
      ),
    )
    const producerIds = producers.map(([id]) => id)
    check(producers.length > 0, `${area}: at least one LCOV producer`)
    const { allow_empty: allowEmpty, ...inputs } = coverage.with ?? {}
    check(
      isDeepStrictEqual(inputs, { area }) &&
        (allowEmpty === undefined || (shared && area === 'web')),
      `${area}: coverage inputs equal its area`,
    )
    check(
      producers.every(([, job]) => job.with?.publish_coverage === publishCoverageExpression),
      `${area}: every producer publishes coverage only on pull requests`,
    )
    check(
      producerIds.every(id => needsOf(coverage).includes(id)),
      `${area}: coverage needs every producer`,
    )
    const gates = Object.entries(jobs).filter(
      ([id, job]) =>
        (!shared || id === area) &&
        job.steps?.some(step => step.uses?.startsWith(resultGateAction)),
    )
    check(
      isDeepStrictEqual(
        gates.map(([id]) => id),
        [area],
      ),
      `${area}: exactly its required result gate`,
    )
    const gate = gates[0]?.[1] ?? {}
    check(needsOf(gate).includes(coverageId), `${area}: required gate needs patch coverage`)
    check(
      !Object.hasOwn(coverage.permissions ?? {}, 'id-token'),
      `${area}: patch coverage has no OIDC`,
    )
    check(
      ['!cancelled()', pullRequestClause].every(clause => clausesOf(coverage.if).includes(clause)),
      `${area}: patch coverage runs on uncancelled pull requests`,
    )
    check(!coverage.if?.includes('merge_group'), `${area}: patch coverage excludes merge groups`)
  }
  for (const job of Object.values(documents['.github/workflows/backend-web.yml']?.jobs ?? {})) {
    for (const upload of fullLcovUploads(calledWorkflow(documents, job))) {
      check(
        /^(backend|web)-/.test(String(upload.with?.suite)),
        'backend-web: LCOV artifact is scoped to an area',
      )
    }
  }
  return violations
}
