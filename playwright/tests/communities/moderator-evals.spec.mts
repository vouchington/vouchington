import { getActiveClassifierConfigurationBySlugFromPrimary } from '../../../backend/services/classifiers/index.mts'
import {
  createEvalPrompt,
  retireEvalPrompt,
} from '../../../backend/test-helpers/data-stores/psql/eval-runner.mts'
import { addEntityBloomKeys } from '../../../backend/services/entity-cache/bloom-filter-repair.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { moderatorEvalsConfig } from '../../../backend/services/evals/moderator-evals-config.mts'
import { claimCommunityClassifierSlot } from '../../../backend/services/classifiers/community-slots.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  createTestMembership,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.use({ storageState: { cookies: [], origins: [] } })

test('signed-out moderators return to evaluations after login', async ({ page }) => {
  const slug = `eval-access-${randomSuffix()}`
  const owner = requireTestValue(await createTestUser({ username: slug }), 'Missing owner')
  const community = await insertTestCommunity({ createdById: owner.id, slug, name: slug })
  await addEntityBloomKeys('communities', [community.id, community.slug])
  await navigateTo(page, `/communities/${slug}/settings/moderation/evals`)
  await expect(page).toHaveURL(/login.*moderation.*evals/)
})

test('a moderator creates a classifier set from moderation settings', async ({ page }) => {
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
  await moderatorEvalsConfig.waitForInitialization()
  const enabled = moderatorEvalsConfig.fields.get('enabled') === true
  const classifier = requireTestValue(
    await getActiveClassifierConfigurationBySlugFromPrimary('community-moderation'),
    'Missing moderation classifier',
  )
  const version = await createEvalPrompt(classifier.classifierId, 'openai')
  try {
    await moderatorEvalsConfig.setFields({ enabled: true })
    expect(await claimCommunityClassifierSlot(moderator.id, community.id)).toBe('ok')
    await loginAsUser(page, moderator.id)
    await navigateTo(page, `/communities/${slug}/settings/moderation`)
    await page.getByRole('link', { name: 'Classifier evaluations' }).click()
    await expect(page.getByRole('heading', { name: 'Classifier evaluations' })).toBeVisible()
    await expect(page.getByText('No evaluation sets yet.')).toBeVisible()
    await page.getByRole('button', { name: 'Create set' }).click()
    await expect(page.getByRole('button', { name: /community-moderation ·/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByRole('heading', { name: 'New case' })).toBeVisible()
    const picker = page.getByRole('combobox', { name: 'Prompt' })
    await expect(picker).toBeEnabled()
    await picker.selectOption(version)
    await expect(picker).toHaveValue(version)
    await expect(page.getByText('Compare a draft against the active prompt')).toHaveCount(0)
  } finally {
    await retireEvalPrompt(version)
    await moderatorEvalsConfig.setFields({ enabled })
  }
})
