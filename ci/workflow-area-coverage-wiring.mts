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

const notMergeGroupClause = "github.event_name != 'merge_group'"
const publishCoverageExpression = `\${{ ${notMergeGroupClause} }}`

export function areaWiringViolations(documents: Documents): string[] {
  const areas = Object.entries(documents).flatMap(([path, document]) =>
    Object.values(document.jobs ?? {}).some(job => job.uses === areaCoverageWorkflow)
      ? [
          {
            area: path.replace(/^\.github\/workflows\//, '').replace(/\.yml$/, ''),
            jobs: document.jobs ?? {},
          },
        ]
      : [],
  )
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
  for (const { area, jobs } of areas) {
    const coverageCalls = Object.entries(jobs).filter(
      ([, job]) => job.uses === areaCoverageWorkflow,
    )
    check(coverageCalls.length === 1, `${area}: exactly one area coverage caller`)
    if (coverageCalls.length !== 1) continue
    const [coverageId, coverage] = coverageCalls[0]!
    const producers = Object.entries(jobs).filter(
      ([, job]) => fullLcovUploads(calledWorkflow(documents, job)).length > 0,
    )
    const producerIds = producers.map(([id]) => id)
    check(producers.length > 0, `${area}: at least one LCOV producer`)
    check(isDeepStrictEqual(coverage.with, { area }), `${area}: coverage inputs equal its area`)
    check(
      producers.every(([, job]) => job.with?.publish_coverage === publishCoverageExpression),
      `${area}: every producer publishes coverage outside merge groups`,
    )
    check(
      producerIds.every(id => needsOf(coverage).includes(id)),
      `${area}: coverage needs every producer`,
    )
    const gates = Object.entries(jobs).filter(([, job]) =>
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
      ['!cancelled()', "github.event_name == 'pull_request'"].every(clause =>
        clausesOf(coverage.if).includes(clause),
      ),
      `${area}: patch coverage runs on uncancelled pull requests`,
    )
    check(!coverage.if?.includes('merge_group'), `${area}: patch coverage excludes merge groups`)
  }
  return violations
}
