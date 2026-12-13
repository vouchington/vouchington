import { randomBytes } from 'node:crypto'
import { write } from '@data-stores/psql'
import { savePersonalKey } from '@services/evals/provider-keys'
import { evalConfig } from '@services/evals/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { setup } from '@voucha/test-helpers/entities/eval-worker'
import { describe, it, expect, onTestFinished, vi } from 'vitest'
import { processEvalJob, requestEvalRun } from './index.mts'

async function personal() {
  const fixture = await setup(true)
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { moderator_enabled: true }))
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  vi.stubEnv(
    'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS',
    `test:base64url:${randomBytes(32).toString('base64url')}`,
  )
  const key = randomBytes(32).toString('hex')
  const saved = await savePersonalKey(fixture.id, 'gemini', key, async () => true)
  return {
    ...fixture,
    key,
    run: { ...fixture.request, byoKeyId: saved.id, pilotCaseId: fixture.caseId },
  }
}

describe('personal eval admission', () => {
  it.each(['private', 'restricted'])('rejects %s cases before enqueue', async visibility => {
    const { id, run, caseId, postId } = await personal()
    await write(
      '/* restrictPersonalEvalCase */ UPDATE eval_cases SET source_visibility=$1,source_post_id=$3 WHERE id=$2',
      [visibility, caseId, postId],
    )
    await expect(requestEvalRun(id, run)).rejects.toMatchObject({ status: 403 })
  })
  it('keeps provider errors and credentials out of progress and history', async () => {
    const { id, run, key, history } = await personal()
    const job = await requestEvalRun(id, run)
    const progress = await write(
      '/* personalEvalProgress */ SELECT progress FROM eval_jobs WHERE id=$1',
      [job],
    )
    expect(JSON.stringify(progress.rows)).not.toContain(key)
    const checkCap = vi.fn<() => Promise<null>>(async () => null)
    const generate = vi.fn<() => Promise<never>>(async () => {
      throw new Error(key)
    })
    await processEvalJob(job, { personalGenerate: generate, checkCap })
    expect(generate).toHaveBeenCalledTimes(1)
    expect(checkCap).not.toHaveBeenCalled()
    const results = await history()
    expect(JSON.stringify(results)).not.toContain(key)
    expect(results.run.arms).toMatchObject([{ provider: 'gemini', model: 'gemini-3.5-flash' }])
  })
})
