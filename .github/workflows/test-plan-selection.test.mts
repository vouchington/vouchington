import { describe, expect, it } from 'vitest'

import { describePlan } from '../../ci/test-plan/report.mts'
import {
  decodeSelection,
  encodeSelection,
  playwrightSelection,
  vitestSelection,
} from '../../ci/test-plan/selection.mts'

function plan(...selected_tests: unknown[]): string {
  return JSON.stringify({ fallback_triggered: false, selected_tests })
}

function test(file: string, ...projects: string[]) {
  return { test_file: file, targets: projects.map(project => ({ project, runner: 'vitest' })) }
}

describe('PR test selection', () => {
  it('routes selected Vitest files to their CI suites and deduplicates paths', () => {
    const text = plan(
      test('./backend/example.test.mts', 'backend-mocks', 'backend-data-stores'),
      test('web/example.test.tsx', 'web', 'web-api'),
      test('web/storybook/example.stories.tsx', 'web-storybook-browser'),
      test('backend/modules/aws/s3.test.mts', 'backend-aws'),
      test('ts-shared/example.test.mts', 'ts-shared'),
    )
    expect(Object.fromEntries(vitestSelection(text))).toEqual({
      'backend-credentialed': ['backend/modules/aws/s3.test.mts'],
      'backend-unit': ['backend/example.test.mts'],
      web: ['web/example.test.tsx'],
      'web-api': ['web/example.test.tsx'],
      'storybook-browser': ['web/storybook/example.stories.tsx'],
    })
  })

  it('rejects malformed plans and planner fallbacks', () => {
    expect(() => vitestSelection('{}')).toThrow('malformed test plan')
    expect(() => vitestSelection(plan(test('web/example.test.tsx', 'unknown')))).toThrow(
      'unrecognized Vitest target',
    )
    expect(() => playwrightSelection('{"fallback_triggered":true}')).toThrow('framework fallback')
  })

  it('keeps only the regular Playwright specs and preserves the empty plan', () => {
    const text = plan(
      { test_file: './playwright/tests/example.spec.mts' },
      { test_file: 'playwright/setup/init.setup.mts' },
      { test_file: 'playwright/credentialed/example.spec.mts' },
    )
    expect(playwrightSelection(text, 'credentialed')).toEqual([
      'playwright/credentialed/example.spec.mts',
    ])
    expect(decodeSelection(encodeSelection(playwrightSelection(text)))).toEqual([
      'playwright/tests/example.spec.mts',
    ])
    expect(decodeSelection(encodeSelection([]))).toEqual([])
    expect(decodeSelection()).toBeUndefined()
  })

  it('reports an owning-project fallback as a subset even when CI requests full suites', () => {
    const fallbackReason = 'Vitest setup configuration changed; selected owning project tests'
    const text = JSON.stringify({
      changed_files: ['config/setup.mts', 'docs/README.md'],
      fallback_triggered: true,
      fallback_reason: fallbackReason,
      selected_tests: [
        {
          ...test('./web/example.test.tsx', 'web'),
          reasons: [{ changed_file: 'config/setup.mts', via: ['Vitest setup fallback'] }],
        },
      ],
    })
    expect(describePlan(text, { wallTimeMs: 39, exitCode: 0 }, null, fallbackReason)).toMatchObject(
      {
        changedFiles: ['config/setup.mts', 'docs/README.md'],
        fallback: true,
        fallbackReason,
        fallbackTriggerFiles: ['config/setup.mts'],
        plannedFiles: 1,
        selectedBySuite: null,
        selectedTests: ['web/example.test.tsx'],
        selectionMode: 'subset',
        wallTimeMs: 39,
      },
    )
  })

  it('records failed planner wall time without counting it as an empty selection', () => {
    const reason = 'planner exited with code 124'
    expect(
      describePlan(undefined, { wallTimeMs: 160_080, exitCode: 124 }, null, reason),
    ).toMatchObject({
      fallback: true,
      plannerError: { error: reason, exitCode: 124 },
      selectedTests: null,
      selectionMode: 'unavailable',
      wallTimeMs: 160_080,
    })
  })
})
