import { describe, expect, it } from 'vitest'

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
      test('ts-shared/example.test.mts', 'ts-shared'),
    )
    expect(Object.fromEntries(vitestSelection(text))).toEqual({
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
    const paths = playwrightSelection(
      plan(
        { test_file: './playwright/tests/example.spec.mts' },
        { test_file: 'playwright/setup/init.setup.mts' },
        { test_file: 'playwright/credentialed/example.spec.mts' },
      ),
    )
    expect(decodeSelection(encodeSelection(paths))).toEqual(['playwright/tests/example.spec.mts'])
    expect(decodeSelection(encodeSelection([]))).toEqual([])
    expect(decodeSelection()).toBeUndefined()
  })
})
