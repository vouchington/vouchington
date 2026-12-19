import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { parse as parseYaml } from 'yaml'
import { describe, expect, it, onTestFinished } from 'vitest'

type Step = {
  'timeout-minutes': number
  'continue-on-error'?: boolean
  id?: string
  if?: string
  name?: string
  run?: string
  uses?: string
  with?: Record<string, unknown>
}

type Workflow = {
  permissions?: Record<string, string>
  jobs?: Record<
    string,
    {
      'timeout-minutes': number
      needs?: string | string[]
      if?: string
      permissions?: Record<string, string>
      steps?: Step[]
    }
  >
}

const readWorkflow = (path: string): [string, Workflow] => {
  const source = readFileSync(path, 'utf8')
  return [source, parseYaml(source) as Workflow]
}

const cases = [
  {
    path: '.github/workflows/publish-backend-images.yml',
    script: '.github/actions/build-backend-images/publish-images.sh',
    caller: '.github/workflows/backend-web.yml',
    callerJob: 'publish-backend-images',
    subjects: ['api', 'worker-cpu', 'worker-io'],
    outputs: ['api_digest', 'worker_cpu_digest', 'worker_io_digest'],
  },
  {
    path: '.github/workflows/publish-web-images.yml',
    script: '.github/actions/build-web-images/publish-image.sh',
    caller: '.github/workflows/backend-web.yml',
    callerJob: 'publish-web-images',
    subjects: ['web'],
    outputs: ['web_digest'],
  },
] as const

describe.each(cases)('$path image provenance', config => {
  const [, workflow] = readWorkflow(config.path)
  const steps = workflow.jobs?.publish?.steps ?? []
  const publishIndex = steps.findIndex(step => step.id === 'publish')

  it('inherits the caller envelope only in the publish job', () => {
    expect(workflow.permissions).toBeUndefined()
    expect(workflow.jobs?.publish).not.toHaveProperty('permissions')
  })

  it('reserves the full step budget for validation and advisory transfer', () => {
    expect(Object.keys(workflow.jobs ?? {}).toSorted()).toEqual(['build', 'publish'])
    const build = workflow.jobs?.build
    const buildSteps = build?.steps ?? []
    const total = (items: Step[]) => items.reduce((sum, step) => sum + step['timeout-minutes'], 0)
    expect(build?.['timeout-minutes']).toBeGreaterThanOrEqual(total(buildSteps))
    expect(workflow.jobs?.publish?.['timeout-minutes']).toBeLessThan(total(steps))
    for (const id of ['archive', 'upload']) {
      const transfer = buildSteps.find(step => step.id === id)
      expect(transfer?.['continue-on-error']).toBe(true)
      expect(transfer?.['timeout-minutes']).toBeGreaterThan(0)
    }
    for (const step of buildSteps.filter(item => item.with?.phase)) {
      expect(step['continue-on-error']).toBeFalsy()
    }
  })

  it('validates locally before handing the archive to merge-group publication', () => {
    const jobs = workflow.jobs
    const buildSteps = jobs?.build?.steps ?? []
    expect(buildSteps.flatMap(step => step.with?.phase ?? [])).toEqual(['build', 'smoke', 'scan'])
    const scan = buildSteps.findIndex(step => step.with?.phase === 'scan')
    const archive = buildSteps.findIndex(step => step.id === 'archive')
    const upload = buildSteps.findIndex(step => step.uses?.startsWith('actions/upload-artifact@'))
    expect(archive).toBeGreaterThan(scan)
    expect(upload).toBeGreaterThan(archive)
    expect(buildSteps[upload]?.id).toBe('upload')
    expect(buildSteps[archive]?.if).toBe("github.event_name == 'merge_group'")
    expect(buildSteps[upload]?.if).toBe(
      "github.event_name == 'merge_group' && steps.archive.outcome == 'success' && steps.archive.outputs.sha256 != ''",
    )
    expect(jobs?.publish?.needs).toBe('build')
    expect(jobs?.publish?.if).toBe(
      "github.event_name == 'merge_group' && needs.build.outputs.archive != ''",
    )
    const artifact = buildSteps[upload]?.with?.name
    expect(artifact).toBeDefined()
    const download = steps.find(step => step.uses === './.github/actions/download-artifact')
    expect(download?.with?.name).toBe(artifact)
    expect(download?.with?.['expected-names']).toBe(artifact)
  })

  it('keeps the merge-group caller permissioned for attestations', () => {
    const [, callerWorkflow] = readWorkflow(config.caller)
    expect(callerWorkflow.jobs?.[config.callerJob]?.permissions).toMatchObject({
      packages: 'write',
      attestations: 'write',
    })
  })

  it('exports each push digest and attests it after the push', () => {
    const publish = steps[publishIndex]
    expect(publish?.if).toContain('success()')
    expect(publish?.run).toBe(`bash --noprofile --norc -e -o pipefail ${config.script}`)
    const script = readFileSync(config.script, 'utf8')
    expect(script).toContain('GITHUB_OUTPUT')
    for (const output of config.outputs) expect(script).toContain(output)

    const attestations = steps.filter(step => step.uses?.startsWith('actions/attest@'))
    expect(attestations).toHaveLength(config.subjects.length)
    for (const subject of config.subjects) {
      const step = attestations.find(
        candidate =>
          candidate.with?.['subject-name'] === `ghcr.io/\${{ github.repository_owner }}/${subject}`,
      )
      expect(step?.uses).toMatch(/^actions\/attest@[0-9a-f]{40}$/u)
      expect(step?.with?.['subject-digest']).toContain('steps.publish.outputs.')
      expect(step?.with?.['create-storage-record']).toBe(false)
      expect(step?.with?.['push-to-registry']).toBe(true)
      expect(step?.if).toContain('success()')
      expect(steps.indexOf(step!)).toBeGreaterThan(publishIndex)
    }
  })

  it('keeps the GHCR credential through attestation and logs out afterward', () => {
    expect(readFileSync(config.script, 'utf8')).toContain('docker login ghcr.io')
    const logoutIndex = steps.findIndex(step => step.name === 'Log out of GHCR')
    expect(logoutIndex).toBeGreaterThan(publishIndex)
    for (const attestation of steps.filter(step => step.uses?.startsWith('actions/attest@'))) {
      expect(logoutIndex).toBeGreaterThan(steps.indexOf(attestation))
    }
    expect(steps[logoutIndex]?.if).toContain('always()')
  })
})

describe.each([
  { area: 'web', workers: '', images: ['web'] },
  { area: 'backend', workers: 'worker-cpu', images: ['api', 'worker-cpu'] },
  { area: 'backend', workers: 'worker-cpu worker-io', images: ['api', 'worker-cpu', 'worker-io'] },
])('$area image handoff ($workers)', ({ area, workers, images }) => {
  const [, workflow] = readWorkflow(`.github/workflows/publish-${area}-images.yml`)
  const archive = workflow.jobs?.build?.steps?.find(step => step.id === 'archive')?.run
  const load = workflow.jobs?.publish?.steps?.find(
    step => step.name === 'Verify and load runtime images',
  )?.run
  function fixture() {
    if (!archive || !load) throw new Error('Missing image handoff commands')
    const root = mkdtempSync(join(tmpdir(), 'image-handoff-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    const runtime = join(root, 'runtime')
    const output = join(root, 'output')
    const env = {
      ...process.env,
      PATH: [resolve('.github/workflows/fixtures/image-handoff'), process.env.PATH].join(delimiter),
      RUNNER_TEMP: root,
      GITHUB_OUTPUT: output,
      IMAGE_REPOSITORY: 'fixture',
      SHA_TAG: 'sha-test',
      WORKERS: workers,
    }
    const run = (command: string, digest = '') =>
      spawnSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', command], {
        encoding: 'utf8',
        env: { ...env, ARCHIVE_SHA: digest },
      })
    const saved = run(archive)
    expect(saved.status).toBe(0)
    const digest = readFileSync(output, 'utf8')
      .trim()
      .replace(/^sha256=/u, '')
    expect(digest).toMatch(/^[0-9a-f]{64}$/u)
    mkdirSync(runtime)
    const file = join(runtime, 'images.tar.zst')
    renameSync(join(root, 'images.tar.zst'), file)
    return { file, loaded: join(root, 'loaded'), verify: () => run(load, digest) }
  }

  it('loads exactly the selected tags and intact bytes', () => {
    const handoff = fixture()
    const result = handoff.verify()
    expect(result.status).toBe(0)
    const tags = images.map(name => `fixture/${name}:sha-test\n`).join('')
    expect(readFileSync(handoff.loaded)).toEqual(
      Buffer.concat([Buffer.from(tags), Buffer.from([0, 255])]),
    )
  })

  it('rejects a corrupt archive before calling Docker', () => {
    const handoff = fixture()
    appendFileSync(handoff.file, 'corruption')
    const result = handoff.verify()
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('images.tar.zst: FAILED')
    expect(existsSync(handoff.loaded)).toBe(false)
  })
})
