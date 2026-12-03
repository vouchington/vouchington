import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { navigateTo, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import {
  assertDomainsStep,
  assertMergeStep,
  seed,
} from '../../helpers/topic-settings-route-steps.mts'

const INSTANCE = { route: 'instance', topicType: 'fediverse_instance' }

test.describe('Instance Settings Routes', () => {
  test.use({ storageState: AUTH_STATE })

  let topicId: string

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const seeded = await seed(INSTANCE, 'settings')
    topicId = seeded.id
  })

  test.beforeEach(async ({ page }) => {
    await setFeatureFlags(page, { fediverse: true })
  })

  test('settings redirects to settings/about and navigates to aliases', async ({ page }) => {
    await navigateTo(page, `/instance/${topicId}/settings`)
    await expect(page).toHaveURL(/\/instance\/[^/]+\/settings\/about$/)
    await expect(page.getByTestId('topic-settings-about')).toBeVisible()
    const settingsTab = page.getByTestId('topic-detail-tab-settings')
    await expect(settingsTab).toBeEnabled()
    await settingsTab.click()
    await expect(page.getByTestId('settings-tab-aliases')).toBeVisible()
    await page.getByTestId('settings-tab-aliases').click()
    await expect(page).toHaveURL(/\/instance\/[^/]+\/settings\/aliases$/)
  })

  test('settings/about updates instance description', async ({ page }) => {
    const { id: aboutTopicId } = await seed(INSTANCE, 'about')
    await navigateTo(page, `/instance/${aboutTopicId}/settings/about`)
    await expect(page).toHaveURL(`/instance/${aboutTopicId}/settings/about`)
    await expect(page.getByTestId('topic-settings-about')).toBeVisible()
    await expect(page.getByTestId('topic-settings-about')).toHaveAttribute('data-hydrated', 'true')
    const markdownInput = page.getByTestId('topic-edit-markdown-input')
    await expect(markdownInput).toBeEnabled()
    await markdownInput.fill('Updated instance description')
    const saveButton = page.getByTestId('save-basic-info')
    await expect(saveButton).toBeEnabled()
    await saveButton.click()
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Basic info updated' }),
    ).toBeVisible()
  })

  test('settings/aliases adds an instance alias', async ({ page }) => {
    const { id: aliasTopicId, suffix } = await seed(INSTANCE, 'aliases')
    const alias = `instance-alias-${suffix}`
    await navigateTo(page, `/instance/${aliasTopicId}/settings/aliases`)
    await expect(page).toHaveURL(`/instance/${aliasTopicId}/settings/aliases`)
    await expect(page.getByTestId('current-aliases-heading')).toContainText('Current Aliases')
    await expect(page.getByTestId('add-aliases-heading')).toBeVisible()
    const aliasesInput = page.getByTestId('aliases-input')
    await aliasesInput.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await expect(aliasesInput).toBeEnabled()
    await aliasesInput.fill(alias)
    const submit = page.getByTestId('add-aliases-submit')
    await expect(submit).toBeEnabled()
    await submit.click()
    await expect(page.getByTestId(`alias-row-${alias}`)).toBeVisible()
  })

  test('settings/behavior updates spending category', async ({ page }) => {
    const { id: behaviorTopicId } = await seed(INSTANCE, 'behavior')
    await navigateTo(page, `/instance/${behaviorTopicId}/settings/behavior`)
    await expect(page).toHaveURL(`/instance/${behaviorTopicId}/settings/behavior`)
    await expect(page.getByTestId('topic-settings-behavior')).toBeVisible()
    await expect(page.getByTestId('topic-type-heading')).toBeVisible()
    await expect(page.getByTestId('spending-category-heading')).toBeVisible()
    const trigger = page.getByTestId('default-spending-frequency-trigger')
    await trigger.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await expect(trigger).toBeEnabled()
    await trigger.click()
    await page.getByTestId('spending-frequency-monthly').click()
    await page.getByTestId('save-spending-category').click()
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Spending category updated' }),
    ).toBeVisible()
  })

  test('settings/domains persists primary domain', async ({ page }) => {
    const domainsTopic = await seed(INSTANCE, 'domains')
    const domainsTopicId = domainsTopic.id
    await navigateTo(page, `/instance/${domainsTopicId}/settings/domains`)
    await expect(page).toHaveURL(`/instance/${domainsTopicId}/settings/domains`)
    await expect(page.getByTestId('domains-heading')).toBeVisible()
    await expect(page.getByTestId('primary-domain-heading')).toBeVisible()
    await expect(page.getByTestId('additional-domains-heading')).toBeVisible()
    await assertDomainsStep(page, domainsTopic)
  })

  test('settings/merge validates merge confirmation', async ({ page }) => {
    const mergeTopic = await seed(INSTANCE, 'merge')
    const mergeTopicId = mergeTopic.id
    await navigateTo(page, `/instance/${mergeTopicId}/settings/merge`)
    await expect(page).toHaveURL(`/instance/${mergeTopicId}/settings/merge`)
    await expect(page.getByTestId('topic-settings-merge')).toBeVisible()
    await expect(page.getByTestId('merge-topic-confirmation-input')).toBeVisible()
    await assertMergeStep(page, mergeTopic)
  })
})
