import { createTestTopic } from '../../../backend/test-helpers/entities/create-test-entities.mts'
import {
  getTopicEmbeddingData,
  updateTopicEmbeddingData,
} from '../../../backend/test-helpers/entities/topics.mts'
import {
  embeddingThresholdsConfig,
  getEmbeddingThreshold,
} from '../../../backend/services/embeddings/thresholds.mts'
import { randomUUID } from 'node:crypto'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { createClassifierFixture } from '../../../backend/test-helpers/data-stores/psql/classifiers.mts'
import { removeEvalSet } from '../../../backend/test-helpers/data-stores/psql/eval-runs.mts'
import { evalConfig } from '../../../backend/services/evals/config.mts'
import { createEvalSet } from '../../../backend/services/evals/sets.mts'
import { requestEvalRun, processEvalJob } from '../../../backend/services/eval-runner/index.mts'

// Every scenario here temporarily enable admin evals. Keep their setup and restoration sequential.
test.describe.configure({ mode: 'default' })
test.use({ storageState: ADMIN_AUTH_STATE })

test('creates a set from the dialog without typing a slug', async ({ page }) => {
  await evalConfig.waitForInitialization()
  const previous = evalConfig.fields.get('global_enabled') === true
  let created: string | null = null
  try {
    await evalConfig.setFields({ global_enabled: true })
    await navigateTo(page, '/admin/evals')
    await page.getByRole('button', { name: 'New set' }).click()
    const dialog = page.getByRole('dialog', { name: 'New set' })
    await expect(dialog.getByRole('textbox')).toHaveCount(0)
    await dialog.getByRole('radio', { name: /^Story writing/ }).check()
    const submitted = page.waitForResponse(
      r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/evals',
    )
    await dialog.getByRole('button', { name: 'Create set' }).click()
    created = (await (await submitted).json()).id
    await expect(page.getByRole('heading', { name: 'Story writing', exact: true })).toBeVisible()
  } finally {
    await evalConfig.setFields({ global_enabled: previous })
    await cleanup(created)
  }
})

test('calibrate an active classifier from a bound suite', async ({ page }) => {
  await evalConfig.waitForInitialization()
  const previous = evalConfig.fields.get('global_enabled') === true
  const admin = await createTestUser({ administrator: true })
  const fixture = await createClassifierFixture()
  await fixture.activateClassifierConfigurations()
  const sets: string[] = []
  try {
    await evalConfig.setFields({ global_enabled: true })
    const id = await createEvalSet(admin, {
      classifierId: fixture.classifierId,
      communityId: null,
      graderKind: 'classifier',
    })
    sets.push(id)
    // Keep this job out of the shared queue. Run the admitted suite inline with deterministic Decisions responses.
    await page.route(`**/api/v1/evals/${id}/runs`, async route => {
      if (route.request().method() !== 'POST') return route.continue()
      const body = route.request().postDataJSON()
      expect(body.promptVersionIds).toStrictEqual([fixture.promptVersionId])
      expect(body.pilotCaseId).toBeUndefined()
      const job = await requestEvalRun(
        admin,
        { evalSetId: id, promptVersionIds: body.promptVersionIds, attempts: 3 },
        async jobId => {
          for (let round = 0; round < 3; round++) {
            await processEvalJob(jobId, {
              checkCap: async () => null,
              decide: async (_model, req) => ({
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
                      {
                        key: fixture.topicCandidateId,
                        probability: req.state.includes('Unrelated announcement') ? 0.1 : 0.9,
                      },
                    ],
                  },
                },
              }),
            })
          }
        },
      )
      await route.fulfill({ json: { id: job } })
    })
    await navigateTo(page, '/admin/evals')
    const suite = page.getByRole('button', { name: fixture.classifierSlug })
    await expect(suite).toBeEnabled()
    await suite.click()
    await page.getByRole('button', { name: 'Add case' }).click()
    await page.getByLabel('Post ID').fill(fixture.postId)
    await page.getByText('Advanced', { exact: true }).click()
    await page.getByLabel('Candidate key (optional)').fill(fixture.topicCandidateId)
    await page.getByLabel('Classifier question').fill('Does this post discuss the topic?')
    await page.getByLabel('Expected match', { exact: true }).check()
    await page.getByRole('dialog').getByRole('button', { name: 'Add case' }).click()
    // The case shows its question and answer, never the candidate key.
    await expect(page.getByText('Match', { exact: true })).toBeVisible()
    await expect(page.getByText(fixture.topicCandidateId)).toHaveCount(0)
    await page.getByRole('button', { name: 'Add case' }).click()
    await page.getByRole('combobox', { name: /^Source/ }).selectOption('custom')
    await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Unrelated announcement')
    await page.getByText('Advanced', { exact: true }).click()
    await page.getByLabel('Candidate key (optional)').fill(fixture.topicCandidateId)
    await page.getByLabel('Classifier question').fill('Does this post discuss the topic?')
    await page.getByRole('dialog').getByRole('button', { name: 'Add case' }).click()
    await expect(page.getByText('No match', { exact: true })).toBeVisible()
    await page.getByRole('tab', { name: 'Runs' }).click()
    await page.getByRole('button', { name: 'Start full run' }).click()
    await page.getByRole('button', { name: /Full run · Completed/ }).click()
    await expect(page.getByRole('heading', { name: 'Every case met its target' })).toBeVisible()
    await page.getByRole('button', { name: /Thresholds ·/ }).click()
    await expect(page.getByText('Suggested bounds · 0.1001 to 0.8999')).toBeVisible()
    await page.getByLabel('Candidate ID').fill(fixture.topicCandidateId)
    await page.getByRole('button', { name: 'Apply suggested threshold' }).click()
    await expect(page.getByText('Threshold applied.')).toBeVisible()
  } finally {
    await evalConfig.setFields({ global_enabled: previous })
    await Promise.all(sets.map(removeEvalSet))
  }
})

async function cleanup(id: string | null) {
  if (id) await removeEvalSet(id)
}

test('confirm a pair and apply the measured topic cutoff', async ({ page }) => {
  await Promise.all([
    evalConfig.waitForInitialization(),
    embeddingThresholdsConfig.waitForInitialization(),
  ])
  const previous = getEmbeddingThreshold('topic_distance')
  const enabled = evalConfig.fields.get('global_enabled') === true
  let owned: string | null = null
  try {
    await evalConfig.setFields({ global_enabled: true })
    await embeddingThresholdsConfig.setFields({ topic_distance: 0.75 })
    for (const i of [0, 1]) {
      const topic = await createTestTopic()
      const embedding = Array.from({ length: 1536 }, (_, index) =>
        index === 0 ? 1 : index === 1 ? i : 0,
      )
      await updateTopicEmbeddingData({
        topicId: topic.id,
        embedding,
        tokens: 2,
        inputSha256: (
          (await getTopicEmbeddingData(topic.id)) as { gemini_embedding_2_content_sha256: Buffer }
        ).gemini_embedding_2_content_sha256,
      })
    }
    await navigateTo(page, '/admin/evals')
    await page.getByRole('tab', { name: 'Embedding calibration' }).click()
    const read = page.waitForResponse(
      r =>
        new URL(r.url()).pathname === '/api/v1/embedding-calibration' &&
        r.request().method() === 'GET',
    )
    await page.getByRole('button', { name: 'Topic semantic search' }).click()
    const initial = await (await read).json()
    expect(initial.setId).toBeNull()
    const sample = page.waitForResponse(r =>
      r.url().endsWith('/api/v1/embedding-calibration/samples'),
    )
    await page.getByRole('button', { name: 'Sample pairs' }).click()
    owned = (await (await sample).json()).setId
    await expect(page.getByRole('button', { name: 'Same (S)' })).toBeEnabled()
    await page.keyboard.press('d')
    await page.getByText('Review a label', { exact: true }).click()
    const review = page.getByRole('button', { name: /^Different ·/ })
    await review.click()
    await expect(review).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('s')
    const suggestion = page.getByText(/^Suggested /)
    await expect(suggestion).toBeVisible()
    const value = Number((await suggestion.innerText()).split(' ')[1])
    expect(value).not.toBe(0.75)
    await page.getByRole('button', { name: 'Apply suggestion' }).click()
    await expect(page.getByText('Threshold saved.')).toBeVisible()
    await expect.poll(() => getEmbeddingThreshold('topic_distance')).toBe(value)
  } finally {
    await embeddingThresholdsConfig.setFields({ topic_distance: previous })
    await evalConfig.setFields({ global_enabled: enabled })
    await cleanup(owned)
  }
})
