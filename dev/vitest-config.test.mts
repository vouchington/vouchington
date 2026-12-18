import { describe, expect, it } from 'vitest'

type VitestProjectConfig = {
  test?: {
    env?: Record<string, string>
    name?: string
    setupFiles?: string[]
  }
}

const rootConfig = (await import('../vitest.config.mts')).default
const vitestProjects = (rootConfig.test?.projects ?? []) as VitestProjectConfig[]

describe('dev-tools Vitest config', () => {
  it('loads worktree resources only for Playwright helpers', () => {
    const users = vitestProjects.filter(project =>
      project.test?.setupFiles?.includes('./test-helpers/vitest.setup.tooling-worktree-env.mts'),
    )
    expect(users.map(project => project.test?.name)).toEqual(['playwright-helpers'])
    expect(users[0]?.test?.setupFiles).toEqual([
      './test-helpers/vitest.setup.tooling-worktree-env.mts',
    ])
  })

  it('uses synthetic buckets for Lambda dev-server fixtures', () => {
    for (const projectName of ['lambdas-portability', 'lambdas-mocks']) {
      const project = vitestProjects.find(
        candidateProject => candidateProject.test?.name === projectName,
      )

      expect(project?.test?.env).toEqual({
        S3_BUCKET_IMAGES: 'test-images',
        S3_BUCKET_RENDERS: 'test-renders',
      })
    }
  })
})
