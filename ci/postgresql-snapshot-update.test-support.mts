import { execFile as execFileCallback } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { writeSnapshotManifest } from './postgresql-snapshot-manifest.mts'

const execFile = promisify(execFileCallback)
export const repository = 'vouchington/vouchington'
export const baseSha = 'b'.repeat(40)
export const headSha = 'a'.repeat(40)
const schemaWorkflow = readFileSync(
  new URL('../.github/workflows/tests-postgres-schema.yml', import.meta.url),
  'utf8',
)
const imageTag = /image: ghcr\.io\/vouchington\/dependency-pgvector:([\w.-]+)@sha256:/u.exec(
  schemaWorkflow,
)?.[1]
if (!imageTag) throw new Error('Expected a pgvector image tag in the schema workflow')
export const image = `ghcr.io/vouchington/dependency-pgvector:${imageTag}@sha256:${'c'.repeat(64)}`
const roots: string[] = []

export async function fixture(): Promise<{ root: string; env: NodeJS.ProcessEnv; output: string }> {
  const root = await mkdtemp(join(tmpdir(), 'snapshot-controller-'))
  roots.push(root)
  const bin = join(root, 'bin')
  await mkdir(bin)
  const workflow = `jobs:\n  postgres-schema-tests:\n    services:\n      postgres:\n        image: ${image}\n`
  await Promise.all([
    writeFile(join(root, 'permission.json'), JSON.stringify({ permission: 'write' })),
    writeFile(
      join(root, 'pr.json'),
      JSON.stringify({
        number: 663,
        state: 'open',
        head: { ref: 'feat/snapshot', sha: headSha, repo: { full_name: repository } },
        base: { ref: 'main', sha: baseSha, repo: { full_name: repository } },
      }),
    ),
    writeFile(
      join(root, 'compare.json'),
      JSON.stringify({ status: 'ahead', merge_base_commit: { sha: baseSha } }),
    ),
    writeFile(
      join(root, 'workflow.json'),
      JSON.stringify({
        encoding: 'base64',
        content: Buffer.from(workflow).toString('base64'),
      }),
    ),
  ])
  const mockGh = join(bin, 'gh')
  await writeFile(
    mockGh,
    `#!/bin/sh
case "$2" in
  */permission) exec /bin/cat "$FAKE_GH_ROOT/permission.json" ;;
  */pulls/*) exec /bin/cat "$FAKE_GH_ROOT/pr.json" ;;
  */compare/*) exec /bin/cat "$FAKE_GH_ROOT/compare.json" ;;
  */contents/*) exec /bin/cat "$FAKE_GH_ROOT/workflow.json" ;;
  *) exit 2 ;;
esac
`,
  )
  await chmod(mockGh, 0o755)
  const event = join(root, 'event.json')
  await writeFile(
    event,
    JSON.stringify({
      issue: { number: 663, pull_request: {} },
      comment: { body: '/postgresql-snapshot-update', user: { login: 'maintainer' } },
      repository: { default_branch: 'main', full_name: repository },
    }),
  )
  const output = join(root, 'output')
  await writeFile(output, '')
  return {
    root,
    output,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      FAKE_GH_ROOT: root,
      GH_TOKEN: 'test-token',
      GITHUB_REPOSITORY: repository,
      GITHUB_EVENT_NAME: 'issue_comment',
      GITHUB_EVENT_PATH: event,
      GITHUB_REF: 'refs/heads/main',
      GITHUB_RUN_ID: '9',
      GITHUB_RUN_ATTEMPT: '1',
      GITHUB_OUTPUT: output,
    },
  }
}

export async function runController(command: string, env: NodeJS.ProcessEnv): Promise<void> {
  await execFile(process.execPath, ['ci/postgresql-snapshot-update.mts', command], {
    cwd: process.cwd(),
    env,
  })
}

export async function git(cwd: string, ...args: string[]): Promise<string> {
  return (
    await execFile('git', args, {
      cwd,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test Author',
        GIT_AUTHOR_EMAIL: 'test@example.invalid',
        GIT_COMMITTER_NAME: 'Test Author',
        GIT_COMMITTER_EMAIL: 'test@example.invalid',
      },
    })
  ).stdout.trim()
}

interface PublicationFixtureOptions {
  /** Create a bare `origin` and push to it: only a case that publishes needs a remote. */
  remote?: boolean
  /** Generate the manifest through the controller process instead of in-process. */
  controllerManifest?: boolean
}

export async function publicationFixture({
  remote: withRemote,
  controllerManifest,
}: PublicationFixtureOptions = {}) {
  const { root, env } = await fixture()
  const candidate = join(root, 'candidate')
  const remote = join(root, 'remote.git')
  const snapshot = join(candidate, 'backend/data-stores/psql/schema-snapshot')
  const markdown = join(candidate, 'docs/generated/postgresql/schema-snapshot')
  await Promise.all([mkdir(markdown, { recursive: true }), mkdir(snapshot, { recursive: true })])
  await Promise.all([
    writeFile(join(snapshot, 'generate.mts'), '// source sentinel\n'),
    writeFile(join(snapshot, 'schema.json'), '{}\n'),
    writeFile(join(snapshot, 'no-mistakes-catalog.json'), '{}\n'),
    writeFile(join(markdown, 'README.md'), '# Schema\n'),
    writeFile(join(markdown, 'orphan.md'), '# Old leaf\n'),
    writeFile(join(markdown, '../README.md'), '# Documentation owner\n'),
  ])
  await git(candidate, 'init', '-b', 'feat/snapshot')
  await git(candidate, 'add', '.')
  await git(candidate, 'commit', '-m', 'initial')
  const actualHead = await git(candidate, 'rev-parse', 'HEAD')
  if (withRemote) {
    await Promise.all([
      git(root, 'init', '--bare', remote),
      git(candidate, 'remote', 'add', 'origin', remote),
    ])
    await git(candidate, 'push', 'origin', 'HEAD:refs/heads/feat/snapshot')
  }
  const pr = JSON.parse(await readFile(join(root, 'pr.json'), 'utf8'))
  pr.head.sha = actualHead
  await writeFile(join(root, 'pr.json'), JSON.stringify(pr))
  const artifact = join(root, 'artifact')
  await mkdir(artifact)
  const publishEnv = {
    ...env,
    SNAPSHOT_PUBLISH_TOKEN: 'test-publish-token',
    SNAPSHOT_PR_NUMBER: '663',
    SNAPSHOT_HEAD_REF: 'feat/snapshot',
    SNAPSHOT_HEAD_SHA: actualHead,
    SNAPSHOT_BASE_REF: 'main',
    SNAPSHOT_BASE_SHA: baseSha,
    SNAPSHOT_POSTGRES_IMAGE: image,
    SNAPSHOT_DEFAULT_BRANCH: 'main',
    SNAPSHOT_ARTIFACT_DIR: artifact,
    SNAPSHOT_CANDIDATE_DIR: candidate,
  }
  if (controllerManifest) {
    await runController('manifest', { ...publishEnv, GITHUB_WORKSPACE: candidate })
  } else {
    await writeSnapshotManifest(candidate, artifact, {
      repository,
      prNumber: 663,
      headRef: 'feat/snapshot',
      headSha: actualHead,
      baseRef: 'main',
      baseSha,
      postgresImage: image,
      runId: 9,
      runAttempt: 1,
    })
  }
  return { root, candidate, remote, snapshot, markdown, actualHead, pr, artifact, publishEnv }
}

export async function removeFixtureRoots(): Promise<void> {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
}
