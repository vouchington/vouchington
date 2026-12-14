import { randomUUID } from 'node:crypto'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { createClassifierFixture } from '../../../backend/test-helpers/data-stores/psql/classifiers.mts'
import { removeEvalSet } from '../../../backend/test-helpers/data-stores/psql/eval-runs.mts'
import { evalConfig } from '../../../backend/services/evals/config.mts'
import { createEvalSet } from '../../../backend/services/evals/cases.mts'
import { requestEvalRun, processEvalJob } from '../../../backend/services/eval-runner/index.mts'

test.use({ storageState: ADMIN_AUTH_STATE })

test('calibrate an active classifier from a post pilot', async ({ page }) => {
  await evalConfig.waitForInitialization()
  const previous = evalConfig.fields.get('admin_enabled') === true
  const admin = await createTestUser({ administrator: true })
  const fixture = await createClassifierFixture()
  await fixture.activateClassifierConfigurations()
  const sets: string[] = []
  try {
    await evalConfig.setFields({ admin_enabled: true })
    const id = await createEvalSet(admin.id, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    sets.push(id)
    // Keep this job out of the shared queue. Run the admitted pilot inline with a deterministic Decisions response.
    await page.route(`**/api/v1/evals/${id}/runs`, async route => {
      if (route.request().method() !== 'POST') return route.continue()
      const body = route.request().postDataJSON()
      expect(body.promptVersionIds).toStrictEqual([fixture.promptVersionId])
      expect(body.pilotCaseId).toBeTruthy()
      const job = await requestEvalRun(
        admin.id,
        { evalSetId: id, pilotCaseId: body.pilotCaseId, promptVersionIds: body.promptVersionIds },
        async jobId => {
          await processEvalJob(jobId, {
            checkCap: async () => null,
            decide: async () => ({
              result: {
                provider: 'openai',
                transport: 'direct',
                model: 'gpt-6-luna',
                responseId: randomUUID(),
                serviceTier: 'default',
                usage: {
                  inputTokens: 100,
                  outputTokens: 20,
                  cacheReadTokens: 0,
                  cacheWrite5mTokens: 0,
                  cacheWrite1hTokens: 0,
                  reasoningOutputTokens: 0,
                },
                output: {
                  scores: [
                    { key: 'a', probability: 0.9 },
                    { key: 'b', probability: 0.1 },
                  ],
                },
              },
            }),
          })
        },
      )
      await route.fulfill({ json: { id: job } })
    })
    await navigateTo(page, '/admin/evals')
    const suite = page.getByRole('button', { name: fixture.classifierSlug })
    await expect(suite).toBeEnabled()
    await suite.click()
    await page.getByLabel('Source ID or text').fill(fixture.postId)
    await page.getByLabel('Classifier question').fill('Does this post discuss the topic?')
    await page.getByLabel('Expected match', { exact: true }).check()
    await page.getByLabel('Second question').fill('Is this an unrelated announcement?')
    await page.getByRole('button', { name: 'Add case' }).click()
    await page.getByRole('button', { name: 'Run pilot' }).click()
    await page.getByRole('button', { name: /Pilot · completed/ }).click()
    await expect(page.getByRole('heading', { name: 'Pilot · met' })).toBeVisible()
    await page.getByRole('button', { name: /Thresholds ·/ }).click()
    await expect(page.getByText('Suggested bounds · 0.1001 to 0.8999')).toBeVisible()
    await page.getByLabel('Candidate ID').fill(fixture.topicCandidateId)
    await page.getByRole('button', { name: 'Apply suggested threshold' }).click()
    await expect(page.getByText('Threshold applied.')).toBeVisible()
  } finally {
    await evalConfig.setFields({ admin_enabled: previous })
    await Promise.all(sets.map(removeEvalSet))
  }
})
