import { createHash } from 'node:crypto'
import { test, expect } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { createTestTopic } from '../../../backend/test-helpers/entities/create-test-entities.mts'
import { updateTopicEmbeddingData } from '../../../backend/test-helpers/entities/topics.mts'
import { evalConfig } from '../../../backend/services/evals/config.mts'
import {
  embeddingThresholdsConfig,
  getEmbeddingThreshold,
} from '../../../backend/services/embeddings/thresholds.mts'
import { removeEvalSet } from '../../../backend/test-helpers/data-stores/psql/eval-runs.mts'

test.use({ storageState: ADMIN_AUTH_STATE })

async function cleanup(id: string | null) {
  if (id) await removeEvalSet(id)
}

test('confirm a pair and apply the measured topic cutoff', async ({ page }) => {
  await Promise.all([
    evalConfig.waitForInitialization(),
    embeddingThresholdsConfig.waitForInitialization(),
  ])
  const previous = getEmbeddingThreshold('topic_distance')
  const enabled = evalConfig.fields.get('admin_enabled') === true
  let owned: string | null = null
  try {
    await evalConfig.setFields({ admin_enabled: true })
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
        inputSha256: createHash('sha256').update(topic.id).digest(),
      })
    }
    await navigateTo(page, '/admin/evals')
    const response = () =>
      page.waitForResponse(
        r => r.url().endsWith('/api/v1/embedding-calibration') && r.request().method() === 'POST',
      )
    const read = response()
    await page.getByRole('button', { name: 'Topic semantic search' }).click()
    const initial = await (await read).json()
    expect(initial.setId).toBeNull()
    const sample = response()
    await page.getByRole('button', { name: 'Sample pairs' }).click()
    owned = (await (await sample).json()).setId
    await expect(page.getByRole('button', { name: 'Same (S)' })).toBeEnabled()
    await page.keyboard.press('d')
    const review = page.getByRole('combobox', { name: 'Review a label' })
    await expect(review).toBeEnabled()
    await review.focus()
    await review.selectOption({ index: 1 })
    await expect(review).not.toHaveValue('')
    await expect(review).toBeFocused()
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
    await evalConfig.setFields({ admin_enabled: enabled })
    await cleanup(owned)
  }
})
