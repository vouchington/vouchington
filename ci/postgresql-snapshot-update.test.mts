import { readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  describeGeneratedSnapshotFiles,
  type SnapshotManifest,
} from './postgresql-snapshot-update-core.mts'
import {
  fixture,
  git,
  headSha,
  image,
  publicationFixture,
  removeFixtureRoots,
  repository,
  runController,
} from './postgresql-snapshot-update.test-support.mts'

describe('PostgreSQL snapshot controller process', () => {
  afterEach(async () => {
    await removeFixtureRoots()
  })

  it('accepts an authorized exact comment and binds the PR revision and image', async () => {
    const { root, env, output } = await fixture()
    await writeFile(
      join(root, 'permission.json'),
      JSON.stringify({ permission: 'write', role_name: 'custom_role' }),
    )
    await runController('prepare', env)
    const values = await readFile(output, 'utf8')
    expect(values).toContain('accepted=true\n')
    expect(values).toContain(`head_sha=${headSha}\n`)
    expect(values).toContain(`postgres_image=${image}\n`)
  })

  it('rejects an unauthorized actor, fork PR, and stale base before generation', async () => {
    const { root, env, output } = await fixture()
    await writeFile(join(root, 'permission.json'), JSON.stringify({ permission: 'read' }))
    await expect(runController('prepare', env)).rejects.toThrow(/permission/)
    await writeFile(join(root, 'permission.json'), JSON.stringify({ permission: 'write' }))
    const pr = JSON.parse(await readFile(join(root, 'pr.json'), 'utf8'))
    pr.head.repo.full_name = 'fork/repo'
    await writeFile(join(root, 'pr.json'), JSON.stringify(pr))
    await expect(runController('prepare', env)).rejects.toThrow(/identity/)
    pr.head.repo.full_name = repository
    await writeFile(join(root, 'pr.json'), JSON.stringify(pr))
    await writeFile(
      join(root, 'compare.json'),
      JSON.stringify({
        status: 'diverged',
        merge_base_commit: { sha: headSha },
      }),
    )
    await expect(runController('prepare', env)).rejects.toThrow(/current base/)
    expect(await readFile(output, 'utf8')).toBe('')
  })

  it('rejects a non-default dispatch ref and ignores a non-command PR comment', async () => {
    const { env, output } = await fixture()
    await expect(
      runController('prepare', { ...env, GITHUB_REF: 'refs/heads/feature' }),
    ).rejects.toThrow(/default branch/)
    const event = JSON.parse(await readFile(env.GITHUB_EVENT_PATH!, 'utf8'))
    event.comment.body = '/postgresql-snapshot-update now'
    await writeFile(env.GITHUB_EVENT_PATH!, JSON.stringify(event))
    await runController('prepare', env)
    expect(await readFile(output, 'utf8')).toBe('')
  })

  it('creates no commit for identical generated output', async () => {
    const { candidate, actualHead, artifact, publishEnv } = await publicationFixture({
      controllerManifest: true,
    })
    const generatedManifest = JSON.parse(
      await readFile(join(artifact, 'manifest.json'), 'utf8'),
    ) as SnapshotManifest
    expect(Object.keys(generatedManifest.files)).toEqual([
      'markdown/README.md',
      'markdown/orphan.md',
      'no-mistakes-catalog.json',
      'schema.json',
    ])
    expect(generatedManifest).toMatchObject({ headSha: actualHead, postgresImage: image })
    await runController('publish', publishEnv)
    expect(await git(candidate, 'rev-parse', 'HEAD')).toBe(actualHead)
  })

  it('rejects a stale PR before publishing', async () => {
    const { root, candidate, actualHead, pr, publishEnv } = await publicationFixture()
    pr.head.sha = 'd'.repeat(40)
    await writeFile(join(root, 'pr.json'), JSON.stringify(pr))
    await expect(runController('publish', publishEnv)).rejects.toThrow(/identity/)
    expect(await git(candidate, 'rev-parse', 'HEAD')).toBe(actualHead)
  })

  it('rejects an unsafe snapshot destination before publishing', async () => {
    const { root, candidate, markdown, actualHead, publishEnv } = await publicationFixture()
    const markdownPath = join(markdown, 'README.md')
    await rm(markdownPath)
    await symlink(join(root, 'permission.json'), markdownPath)
    await expect(runController('publish', publishEnv)).rejects.toThrow(
      /Unsafe snapshot destination/,
    )
    expect(await git(candidate, 'rev-parse', 'HEAD')).toBe(actualHead)
  })

  it('publishes only generated changes', async () => {
    const { candidate, remote, snapshot, markdown, actualHead, artifact, publishEnv } =
      await publicationFixture({ remote: true })
    await writeFile(join(artifact, 'schema.json'), '{"formatVersion":2}\n')
    await writeFile(join(artifact, 'no-mistakes-catalog.json'), '{"coverage":"complete"}\n')
    await writeFile(join(artifact, 'markdown/README.md'), '# Updated schema\n')
    await rm(join(artifact, 'markdown/orphan.md'))
    const manifest = JSON.parse(
      await readFile(join(artifact, 'manifest.json'), 'utf8'),
    ) as SnapshotManifest
    manifest.files = await describeGeneratedSnapshotFiles(artifact)
    await writeFile(join(artifact, 'manifest.json'), JSON.stringify(manifest))
    await runController('publish', publishEnv)
    expect(await git(candidate, 'rev-parse', 'HEAD')).not.toBe(actualHead)
    expect(await git(remote, 'rev-parse', 'refs/heads/feat/snapshot')).toBe(
      await git(candidate, 'rev-parse', 'HEAD'),
    )
    expect(
      await git(candidate, 'show', 'HEAD:backend/data-stores/psql/schema-snapshot/schema.json'),
    ).toBe('{"formatVersion":2}')
    expect(
      await git(
        candidate,
        'show',
        'HEAD:backend/data-stores/psql/schema-snapshot/no-mistakes-catalog.json',
      ),
    ).toBe('{"coverage":"complete"}')
    expect(
      (await git(candidate, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).split(
        '\n',
      ),
    ).toEqual([
      'backend/data-stores/psql/schema-snapshot/no-mistakes-catalog.json',
      'backend/data-stores/psql/schema-snapshot/schema.json',
      'docs/generated/postgresql/schema-snapshot/README.md',
      'docs/generated/postgresql/schema-snapshot/orphan.md',
    ])
    expect(await readFile(join(snapshot, 'generate.mts'), 'utf8')).toBe('// source sentinel\n')
    expect(await readFile(join(markdown, '../README.md'), 'utf8')).toBe('# Documentation owner\n')
    expect(await readFile(join(markdown, 'README.md'), 'utf8')).toBe('# Updated schema\n')
    await expect(readFile(join(markdown, 'orphan.md'))).rejects.toThrow(/ENOENT/)
  })
})
