import { readFileSync } from 'node:fs'

import { parse as parseYaml } from 'yaml'
import { describe, expect, it } from 'vitest'

type Step = {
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
    { needs?: string | string[]; if?: string; permissions?: Record<string, string>; steps?: Step[] }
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

  it('validates locally before handing the archive to merge-group publication', () => {
    const jobs = workflow.jobs
    const buildSteps = jobs?.build?.steps ?? []
    expect(buildSteps.flatMap(step => step.with?.phase ?? [])).toEqual(['build', 'smoke', 'scan'])
    const scan = buildSteps.findIndex(step => step.with?.phase === 'scan')
    const archive = buildSteps.findIndex(step => step.id === 'archive')
    const upload = buildSteps.findIndex(step => step.uses?.startsWith('actions/upload-artifact@'))
    expect(archive).toBeGreaterThan(scan)
    expect(upload).toBeGreaterThan(archive)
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
    expect(steps.some(step => step.run?.includes('sha256sum -c -'))).toBe(true)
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
