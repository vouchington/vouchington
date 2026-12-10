import { stringify } from 'yaml'
import type { Workflow } from '../workflow-area-coverage-model.mts'

/** A finite five-area graph; its values are independent of the policy implementation. */
export function areaCoverageDocuments(): Record<string, Workflow> {
  const documents: Record<string, Workflow> = {}
  for (const area of ['backend', 'cloudflare-worker', 'lambdas', 'tooling', 'web']) {
    documents[`.github/workflows/${area}.yml`] = {
      jobs: {
        first: {
          uses: `./.github/workflows/tests-${area}.yml`,
          with: { publish_coverage: "${{ github.event_name == 'pull_request' }}" },
        },
        second: {
          uses: `./.github/workflows/tests-${area}.yml`,
          with: { publish_coverage: "${{ github.event_name == 'pull_request' }}" },
        },
        coverage: {
          uses: './.github/workflows/ci-area-coverage.yml',
          with: { area },
          needs: ['first', 'second'],
          if: "!cancelled() && github.event_name == 'pull_request'",
        },
        [area]: {
          needs: ['coverage'],
          steps: [
            {
              uses: `vouchington/vouchington-tooling/.github/actions/ci-required-result-gate@${'1'.repeat(40)}`,
            },
          ],
        },
      },
    }
    documents[`.github/workflows/tests-${area}.yml`] = {
      jobs: {
        ...(area === 'backend' ? { seed: { steps: [{ run: 'true' }] } } : {}),
        suite: {
          steps: [
            {
              uses: `vouchington/vouchington-tooling/.github/actions/upload-full-lcov@${'1'.repeat(40)}`,
              if: '${{ inputs.publish_coverage }}',
              with: { suite: area },
            },
            {
              uses: `vouchington/vouchington-tooling/.github/actions/upload-full-lcov@${'1'.repeat(40)}`,
              if: "${{ inputs.publish_coverage && steps.upload.outcome == 'failure' }}",
              with: { suite: area, 'name-suffix': '-retry' },
            },
            { env: { FAMILY: 'full-lcov', SUITE: area }, if: '${{ inputs.publish_coverage }}' },
          ],
        },
      },
    }
  }
  documents['.github/workflows/ci-area-coverage.yml'] = {
    jobs: {
      coverage: {
        permissions: { actions: 'read', contents: 'read' },
        steps: [{ run: './ci/coverage-artifacts.sh area-check' }],
      },
    },
  }
  return documents
}

export function areaCoverageSources(documents = areaCoverageDocuments()): Record<string, string> {
  return Object.fromEntries(
    Object.entries(documents).map(([path, document]) => [path, stringify(document)]),
  )
}
