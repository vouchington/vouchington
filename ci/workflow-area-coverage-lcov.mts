import { isDeepStrictEqual } from 'node:util'
import {
  areaCoverageWorkflow,
  fullLcovUploads,
  needsOf,
  type Step,
  type Documents,
} from './workflow-area-coverage-model.mts'

const coverageGuard =
  /^\$\{\{\s*inputs\.publish_coverage(?:\s*&&\s*!inputs\.skip_\w+)*(?:\s*&&\s*inputs\.(?:node|browser)_test_selection\s*!=\s*'\[\]')?(?:\s*&&\s*needs\.([\w-]+)\.result\s*==\s*'success')?\s*\}\}$/

/** Preserve the upload/finalizer protocol independently of the PR-only coverage job. */
export function areaLcovViolations(documents: Documents): string[] {
  const areas = Object.values(documents).filter(document =>
    Object.values(document.jobs ?? {}).some(job => job.uses === areaCoverageWorkflow),
  )
  const reusables = [
    ...new Set(
      areas.flatMap(document =>
        Object.values(document.jobs ?? {}).flatMap(job => (job.uses ? [job.uses.slice(2)] : [])),
      ),
    ),
  ].filter(path => fullLcovUploads(documents[path]).length > 0)
  const violations: string[] = []
  const check = (valid: boolean, label: string): void => {
    if (!valid) violations.push(label)
  }
  check(reusables.length > 0, 'LCOV: at least one reusable producer')
  for (const path of reusables) {
    const uploads = fullLcovUploads(documents[path])
    for (const upload of uploads) {
      const condition = upload.if ?? ''
      check(
        /^\$\{\{ inputs\.publish_coverage[ }]/.test(condition),
        `${path}: LCOV upload starts with publish_coverage`,
      )
      check(
        isDeepStrictEqual(
          upload.with?.['name-suffix'],
          condition.includes(".outcome == 'failure'") ? '-retry' : undefined,
        ),
        `${path}: LCOV retry suffix matches its condition`,
      )
      check(
        !/coverage-stamp|publish_coverage_pair|cancelled/.test(condition),
        `${path}: LCOV upload is independent of coverage and cancellation`,
      )
    }
    for (const suite of new Set(uploads.map(upload => upload.with?.suite))) {
      const isOutcomeStep = (step: Step) =>
        step.env?.FAMILY === 'full-lcov' && step.env?.SUITE === suite
      const job = Object.values(documents[path]?.jobs ?? {}).find(candidate =>
        candidate.steps?.some(isOutcomeStep),
      )
      const outcome = job?.steps?.find(isOutcomeStep)
      const initialUploads = uploads.filter(
        upload => upload.with?.suite === suite && upload.with?.['name-suffix'] === undefined,
      )
      const condition = outcome?.if ?? ''
      const guard = coverageGuard.exec(condition)
      const prerequisite = guard?.[1]
      check(
        guard !== null &&
          (prerequisite === undefined ||
            (job !== undefined && needsOf(job).includes(prerequisite))) &&
          initialUploads.length > 0 &&
          initialUploads.every(upload => upload.if === condition),
        `${path}: LCOV finalizer uses publish_coverage and matches the initial upload guard for ${String(suite)}`,
      )
    }
  }
  return violations
}

/** Check the permissions and entry point of the reusable patch coverage job. */
export function areaCoverageReusableViolations(documents: Documents): string[] {
  const violations: string[] = []
  const check = (valid: boolean, label: string): void => {
    if (!valid) violations.push(label)
  }
  const coveragePath = '.github/workflows/ci-area-coverage.yml'
  const coverage = documents[coveragePath]?.jobs?.coverage
  check(
    isDeepStrictEqual(coverage?.permissions, { actions: 'read', contents: 'read' }),
    'coverage reusable: exact read-only permissions',
  )
  check(
    coverage?.steps?.at(-1)?.run?.includes('./ci/coverage-artifacts.sh area-check') === true,
    'coverage reusable: final step checks area artifacts',
  )
  return violations
}
