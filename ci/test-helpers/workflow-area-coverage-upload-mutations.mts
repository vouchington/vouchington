import type { Step, Workflow } from '../workflow-area-coverage-model.mts'

type Mutation = {
  name: string
  mutate: (documents: Record<string, Workflow>) => void
  violations: string[]
}
const suite = (documents: Record<string, Workflow>): Step[] =>
  documents['.github/workflows/tests-backend.yml']!.jobs!.suite!.steps!
const finalizerViolation =
  '.github/workflows/tests-backend.yml: LCOV finalizer uses publish_coverage and matches the initial upload guard for backend'

export const areaUploadMutations: Mutation[] = [
  {
    name: 'retry suffix',
    mutate: d => {
      suite(d)[1]!.with!['name-suffix'] = undefined
    },
    violations: [
      '.github/workflows/tests-backend.yml: LCOV retry suffix matches its condition',
      finalizerViolation,
    ],
  },
  {
    name: 'upload coverage condition',
    mutate: d => {
      suite(d)[0]!.if = '${{ true }}'
    },
    violations: [
      '.github/workflows/tests-backend.yml: LCOV upload starts with publish_coverage',
      finalizerViolation,
    ],
  },
  {
    name: 'coverage-independent upload',
    mutate: d => {
      suite(d)[0]!.if = '${{ inputs.publish_coverage && coverage-stamp }}'
    },
    violations: [
      '.github/workflows/tests-backend.yml: LCOV upload is independent of coverage and cancellation',
      finalizerViolation,
    ],
  },
  {
    name: 'upload finalizer',
    mutate: d => {
      suite(d)[2]!.if = '${{ always() }}'
    },
    violations: [finalizerViolation],
  },
  {
    name: 'matching upload and finalizer guards that bypass publish_coverage',
    mutate: d => {
      suite(d)[0]!.if = '${{ inputs.publish_coverage || !inputs.skip_analyzer }}'
      suite(d)[2]!.if = suite(d)[0]!.if
    },
    violations: [finalizerViolation],
  },
  {
    name: 'finalizer that omits the initial upload skip guard',
    mutate: d => {
      suite(d)[0]!.if = '${{ inputs.publish_coverage && !inputs.skip_analyzer }}'
    },
    violations: [finalizerViolation],
  },
  {
    name: 'matching guards check the outcome of an actual prerequisite',
    mutate: d => {
      d['.github/workflows/tests-backend.yml']!.jobs!.suite!.needs = ['seed']
      const condition = "${{ inputs.publish_coverage && needs.seed.result == 'success' }}"
      suite(d)[0]!.if = condition
      suite(d)[2]!.if = condition
    },
    violations: [],
  },
  {
    name: 'matching guards reference a job outside needs',
    mutate: d => {
      const condition = "${{ inputs.publish_coverage && needs.seed.result == 'success' }}"
      suite(d)[0]!.if = condition
      suite(d)[2]!.if = condition
    },
    violations: [finalizerViolation],
  },
  {
    name: 'blocking credentials',
    mutate: d => {
      d['.github/workflows/ci-area-coverage.yml']!.jobs!.coverage!.permissions = {
        contents: 'write',
      }
    },
    violations: ['coverage reusable: exact read-only permissions'],
  },
  {
    name: 'blocking command',
    mutate: d => {
      d['.github/workflows/ci-area-coverage.yml']!.jobs!.coverage!.steps = [{ run: 'true' }]
    },
    violations: ['coverage reusable: final step checks area artifacts'],
  },
  {
    name: 'missing LCOV finalizer',
    mutate: d => {
      suite(d).pop()
    },
    violations: [finalizerViolation],
  },
]
