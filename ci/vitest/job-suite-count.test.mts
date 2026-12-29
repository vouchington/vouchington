import { mkdirSync, mkdtempDisposableSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { webProjects } from '../../test-helpers/vitest-config/web-projects.mts'
import { countJobSuiteFiles, jobSuiteFiles } from './job-suite-count.mts'

describe('countJobSuiteFiles', () => {
  it('assigns Storybook config tests once to full web shards alongside ordinary tests', () => {
    using root = mkdtempDisposableSync(join(tmpdir(), 'web-suite-'))
    const paths = ['web/.storybook/aliases.test.ts', 'web/.storybook/ui.test.tsx', 'web/a.test.ts']
    for (const file of [...paths, 'web/.next/build.test.ts', 'web/storybook/story.test.tsx']) {
      const path = join(root.path, file)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, '')
    }
    const web = webProjects.filter(
      project => typeof project === 'object' && 'test' in project && project.test?.name === 'web',
    )
    expect(jobSuiteFiles(root.path, web).get('test-web')).toEqual(paths)
  })

  it('counts backend and web fixture projects with their roots and excludes', () => {
    const root = mkdtempSync(join(tmpdir(), 'vitest-project-count-'))
    try {
      for (const file of [
        'backend/present.test.mts',
        'backend/other.test.mts',
        'backend/excluded.test.mts',
        'web/widget.test.tsx',
      ]) {
        const path = join(root, file)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, '')
      }
      const counts = countJobSuiteFiles(root, [
        {
          root: 'backend',
          test: {
            name: 'backend-data-stores',
            include: ['*.test.mts'],
            exclude: ['excluded.test.mts'],
          },
        },
        { test: { root: 'web', name: 'web', include: ['*.test.tsx'] } },
        { test: { name: 'unmapped-fixture', include: ['missing.test.mts'] } },
      ])

      expect(Object.fromEntries(counts)).toEqual({ 'test-backend-unit': 2, 'test-web': 1 })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects an empty owned project even when another project fills its job', () => {
    const root = mkdtempSync(join(tmpdir(), 'vitest-project-count-'))
    try {
      writeFileSync(join(root, 'present.test.mts'), '')
      expect(() =>
        countJobSuiteFiles(root, [
          { test: { name: 'backend-data-stores', include: ['present.test.mts'] } },
          { test: { name: 'backend-real-glide-mq', include: ['missing.test.mts'] } },
        ]),
      ).toThrow(
        'Vitest project backend-real-glide-mq owned by test-backend-unit selects no test files',
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('counts overlapping owned project files once in their job union', () => {
    const root = mkdtempSync(join(tmpdir(), 'vitest-project-count-'))
    try {
      writeFileSync(join(root, 'shared.test.mts'), '')
      writeFileSync(join(root, 'other.test.mts'), '')
      const counts = countJobSuiteFiles(root, [
        { test: { name: 'backend-data-stores', include: ['*.test.mts'] } },
        { test: { name: 'backend-real-glide-mq', include: ['shared.test.mts'] } },
      ])
      expect(counts.get('test-backend-unit')).toBe(2)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
