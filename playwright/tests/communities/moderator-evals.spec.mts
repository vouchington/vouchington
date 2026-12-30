import { getActiveClassifierConfigurationBySlugFromPrimary } from '../../../backend/services/classifiers/index.mts'
import {
  createEvalPrompt,
  findEvalJobIdForSet,
  retireEvalPrompt,
} from '../../../backend/test-helpers/data-stores/psql/eval-runner.mts'
import { addEntityBloomKeys } from '../../../backend/services/entity-cache/bloom-filter-repair.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { moderatorEvalsConfig } from '../../../backend/services/evals/moderator-evals-config.mts'
import { evalConfig, getEvalConfig } from '../../../backend/services/evals/config.mts'
import { readEvalHistory } from '../../../backend/services/evals/history.mts'
import { processEvalJob } from '../../../backend/services/eval-runner/index.mts'
import { runEvalDecision } from '../../../backend/services/eval-runner/decisions.mts'
import {
  makeOpenAIStructuredDecisionBody,
  makeStructuredDecisionResponse,
} from '../../../backend/test-helpers/structured-decisions-fixtures.mts'
import type { StructuredDecisionFetch } from '../../../backend/modules/structured-decisions/types.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import {
  createTestMembership,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test('signed-out moderators return to evaluations after login', async ({ page }) => {
  const slug = `eval-access-${randomSuffix()}`
  const owner = requireTestValue(await createTestUser({ username: slug }), 'Missing owner')
  const community = await insertTestCommunity({ createdById: owner.id, slug, name: slug })
  await addEntityBloomKeys('communities', [community.id, community.slug])
  await navigateTo(page, `/communities/${slug}/settings/moderation/evals`)
  await expect(page).toHaveURL(/login.*moderation.*evals/)
})

test('a moderator runs a pilot and full suite, then switches to a personal key at quota', async ({
  page,
}) => {
  const slug = `eval-mod-${randomSuffix()}`
  const moderator = requireTestValue(await createTestUser({ username: slug }), 'Missing moderator')
  const owner = requireTestValue(await createTestUser(), 'Missing owner')
  const community = await insertTestCommunity({ createdById: owner.id, slug, name: slug })
  await addEntityBloomKeys('communities', [community.id, community.slug])
  await insertTestCommunityMember({
    communityId: community.id,
    userId: moderator.id,
    role: 'moderator',
  })
  await createTestMembership({ user_id: moderator.id })
  await Promise.all([
    moderatorEvalsConfig.waitForInitialization(),
    evalConfig.waitForInitialization(),
  ])
  const previousLimit = getEvalConfig().fullRunsPerCommunity
  const enabled = moderatorEvalsConfig.fields.get('enabled') === true
  const classifier = requireTestValue(
    await getActiveClassifierConfigurationBySlugFromPrimary('community-moderation'),
    'Missing moderation classifier',
  )
  const version = await createEvalPrompt(classifier.classifierId, 'openai')
  try {
    await moderatorEvalsConfig.setFields({ enabled: true })
    await evalConfig.setFields({ full_runs_per_community: 1 })
    await loginAsUser(page, moderator.id)
    await navigateTo(page, `/communities/${slug}/settings/moderation`)
    await page.getByRole('button', { name: 'Use a slot' }).click()
    await expect(page.getByText('A slot is active for this community.')).toBeVisible()
    await page.getByRole('link', { name: 'Classifier evaluations' }).click()
    await expect(page.getByRole('heading', { name: 'Classifier evaluations' })).toBeVisible()
    await expect(page.getByText('No evaluation sets yet.')).toBeVisible()
    await page.getByRole('button', { name: 'Create set' }).click()
    await expect(page.getByRole('heading', { name: 'Community rules' })).toBeVisible()
    await page.getByRole('tab', { name: 'Runs' }).click()
    const picker = page.getByRole('combobox', { name: 'Prompt' })
    await expect(picker).toBeEnabled()
    await picker.selectOption(version)
    await expect(picker).toHaveValue(version)
    await expect(page.getByText('Compare a draft against the active prompt')).toHaveCount(0)

    await page.getByRole('tab', { name: 'Cases' }).click()
    await page.getByRole('button', { name: 'Add case' }).click()
    await page.getByRole('combobox', { name: /^Source/ }).selectOption('custom')
    await page.getByRole('textbox', { name: 'Text', exact: true }).fill('A dog in the park')
    await page.getByLabel('Classifier question').fill('Does this mention a dog?')
    await page.getByLabel('Expected match', { exact: true }).check()
    const added = page.waitForResponse(
      r => r.request().method() === 'POST' && r.url().endsWith('/cases'),
    )
    await page.getByRole('button', { name: 'Add case and run pilot' }).click()
    const response = await added
    expect(response.ok()).toBe(true)
    const setId = requireTestValue(
      new URL(response.url()).pathname.split('/').at(-2),
      'Missing suite',
    )
    const pilot = requireTestValue(await findEvalJobIdForSet(setId), 'Missing pilot')
    await finishJob(pilot, false)
    // Starting the pilot moved to the Runs tab. The case shows its question, never its key.
    const runs = page.getByRole('tab', { name: 'Runs' })
    await expect(runs).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: 'Cases' }).click()
    await expect(page.getByText('Does this mention a dog?')).toBeVisible()
    await runs.click()
    const refresh = page.getByRole('button', { name: 'Refresh results' })
    await refresh.click()
    await page.getByRole('button', { name: /Pilot · Completed/ }).click()
    await expect(page.getByRole('heading', { name: 'Every case met its target' })).toBeVisible()

    const submitRun = async (name: string, personal: boolean) => {
      const submitted = page.waitForResponse(
        r => r.request().method() === 'POST' && r.url().endsWith(`/${setId}/runs`),
      )
      await page.getByRole('button', { name }).click()
      const run = await submitted
      expect(run.ok()).toBe(true)
      expect(run.request().postDataJSON().promptVersionIds).toStrictEqual([version])
      const { id } = await run.json()
      await finishJob(id, personal)
      const history = await readEvalHistory(moderator, setId, { runId: id })
      const published = requireTestValue(history.page.results[0], 'Missing submitted run')
      expect(published.byo_key_id !== null).toBe(personal)
      await refresh.click()
      const completed = page.getByRole('button', { name: /Full run · Completed/ })
      await expect(completed).toHaveCount(personal ? 2 : 1)
      await page
        .getByRole('list', { name: 'Run history' })
        .getByRole('listitem')
        .filter({ hasText: personal ? 'Verdict: Missed' : 'Verdict: Met' })
        .getByRole('button', { name: /Full run · Completed/ })
        .click()
      await expect(
        page.getByRole('heading', {
          name: personal ? 'At least one case missed its target' : 'Every case met its target',
          exact: true,
        }),
      ).toBeVisible()
    }
    await submitRun('Start full run', false)
    await expect(
      page.getByText('Community run quota exhausted. Personal runs remain available.'),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start full run' })).toHaveCount(0)
    await page.getByText('Personal provider keys', { exact: true }).click()
    await page.getByLabel('API key', { exact: true }).fill('playwright-evals-1234')
    await page.getByRole('button', { name: 'Save key' }).click()
    await submitRun('Run with openai · 1234', true)
  } finally {
    await evalConfig.setFields({ full_runs_per_community: previousLimit })
    await retireEvalPrompt(version)
    await moderatorEvalsConfig.setFields({ enabled })
  }
})

// Playwright starts the API without queue workers. Consume its admitted jobs in process.
async function finishJob(id: string, personal: boolean) {
  const authorizations: string[] = []
  const fetch: StructuredDecisionFetch = async (_url, init) => {
    authorizations.push(new Headers(init?.headers as HeadersInit).get('authorization') ?? '')
    return makeStructuredDecisionResponse(
      makeOpenAIStructuredDecisionBody({
        answers: [{ name: 'a', type: 'predicate', probability: personal ? 0.05 : 0.95 }],
      }),
    )
  }
  await processEvalJob(id, {
    decide: (model, request) =>
      runEvalDecision(model, request, { apiKey: 'playwright-platform', fetch }),
    decisionFetch: fetch,
  })
  expect(authorizations.length).toBeGreaterThan(0)
  expect(new Set(authorizations)).toStrictEqual(
    new Set([personal ? 'Bearer playwright-evals-1234' : 'Bearer playwright-platform']),
  )
}
