import type { Job, Workflow } from '../workflow-area-coverage-model.mts'

type Mutation = {
  name: string
  mutate: (documents: Record<string, Workflow>) => void
  violations: string[]
}
const backend = (documents: Record<string, Workflow>): Record<string, Job> =>
  documents['.github/workflows/backend.yml']!.jobs!
/** Each mutation names an independently literal regression expectation. */
export const areaCoverageMutations: Mutation[] = [
  {
    name: 'coverage area input',
    mutate: d => {
      backend(d).coverage!.with = { area: 'wrong' }
    },
    violations: ['backend: coverage inputs equal its area'],
  },
  {
    name: 'producer coverage on nightly and dispatch runs',
    mutate: d => {
      backend(d).first!.with!.publish_coverage = "${{ github.event_name != 'merge_group' }}"
    },
    violations: ['backend: every producer publishes coverage only on pull requests'],
  },
  {
    name: 'coverage dependencies',
    mutate: d => {
      backend(d).coverage!.needs = ['first']
    },
    violations: ['backend: coverage needs every producer'],
  },
  {
    name: 'gate dependency',
    mutate: d => {
      backend(d).backend!.needs = []
    },
    violations: ['backend: required gate needs patch coverage'],
  },
  {
    name: 'patch OIDC',
    mutate: d => {
      backend(d).coverage!.permissions = { 'id-token': 'write' }
    },
    violations: ['backend: patch coverage has no OIDC'],
  },
  {
    name: 'PR-only patch check',
    mutate: d => {
      backend(d).coverage!.if = '!cancelled()'
    },
    violations: ['backend: patch coverage runs on uncancelled pull requests'],
  },
  {
    name: 'merge-group patch check',
    mutate: d => {
      backend(d).coverage!.if += ' && merge_group'
    },
    violations: ['backend: patch coverage excludes merge groups'],
  },
  {
    name: 'wrong result gate identity',
    mutate: d => {
      const { backend: gate, ...others } = backend(d)
      d['.github/workflows/backend.yml']!.jobs = { ...others, wrong: gate! }
    },
    violations: ['backend: exactly its required result gate'],
  },
]
