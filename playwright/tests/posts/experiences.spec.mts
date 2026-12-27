import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'

import {
  CONTRIBUTING_USER_AGE_MS,
  createTestPost,
  createTestUserWithAge,
  insertTestTopic,
  insertTestBankAccount,
  insertTestCard,
} from '../../../backend/test-helpers/index.mts'

let contributorId: string
let creditCardName = ''
let bankAccountName = ''
let untemplatedName = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  // One worker can run this hook more than once, so names made at module level would repeat.
  creditCardName = `Harbor Credit Card ${crypto.randomUUID().slice(0, 8)}`
  bankAccountName = `Harbor Bank Account ${crypto.randomUUID().slice(0, 8)}`
  untemplatedName = `Harbor Hiking Group ${crypto.randomUUID().slice(0, 8)}`
  const contributor = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  if (!contributor) throw new Error('Failed to create experience contributor')
  contributorId = contributor.id
  await Promise.all([
    // The explore page links to the filtered list only when there is an experience to list.
    createTestPost({
      user: contributor,
      post_type: 'experience',
      experience_template_key: 'credit_card',
    }),
    insertTestCard({ createdById: contributorId, name: creditCardName }),
    insertTestBankAccount({ createdById: contributorId, name: bankAccountName }),
    insertTestTopic({
      createdById: contributorId,
      name: untemplatedName,
      slug: `harbor-hiking-${crypto.randomUUID()}`,
    }),
  ])
})

test.describe('Experiences Page', () => {
  test('opens a guide from the experience feed', async ({ page }) => {
    await navigateTo(page, '/experiences')
    await page.getByRole('link', { name: 'Credit card experiences' }).click()

    await expect(page).toHaveURL('/explore/credit-cards')
    await expect(
      page.getByRole('heading', { name: 'Credit card experiences', level: 1 }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'Share your experience' })).toHaveAttribute(
      'href',
      '/login?next=%2Fexperiences%2Fcreate%3Ftemplate%3Dcredit_card',
    )
  })

  test('opens the card form from the credit card search page', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/explore/credit-card-data-points')
    await page.getByRole('link', { name: 'Share your experience' }).click()

    await expect(page.getByTestId('new-experience-heading')).toBeVisible()
    await expect(page).toHaveURL('/experiences/create?template=credit_card')
    await expect(page.getByText('Credit card', { exact: true })).toBeVisible()
  })

  test('lists one kind of experience from its explore page, then all of them', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/explore/credit-card-data-points')
    await page
      .getByTestId('latest-experiences')
      .getByRole('link', { name: 'See all matching experiences' })
      .click()

    await expect(page).toHaveURL('/experiences?template=credit_card')
    const filter = page.getByTestId('experience-template-filter')
    await expect(
      filter.getByRole('heading', { name: 'Credit card experiences', level: 2 }),
    ).toBeVisible()

    await filter.getByRole('link', { name: 'Show all experiences' }).click()
    await expect(page).toHaveURL('/experiences')
    await expect(filter).toHaveCount(0)
  })

  test('opens the full list from the cards on the home and family page', async ({ page }) => {
    // A signed-in read skips the shared cache, which can hold an empty list from another test.
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/explore/home-and-family')
    const cards = page.getByTestId('landing-cards')
    await expect(cards.getByRole('listitem')).not.toHaveCount(0)

    await cards.getByRole('link', { name: 'Browse experiences' }).click()
    await expect(page).toHaveURL('/experiences')
  })

  test('should display experiences list page', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences')

    await expect(page.getByTestId('post-type-title-dropdown-trigger')).toContainText('Experiences')
    await expect(page.getByTestId('list-filters-search-input')).toBeVisible()
  })
})

test.describe('Create Experience Page', () => {
  test('redirects to login when not authenticated', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/experiences/create')
    // Should redirect to login
    await page.waitForURL(/\/login/)
    expect(page.url()).toContain('/login')
  })

  test('shows create form for authenticated user', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences/create')

    await expect(page.getByTestId('new-experience-heading')).toBeVisible()

    await expect(page.getByRole('combobox', { name: 'Primary topic', exact: true })).toBeVisible()
  })

  test('uses the primary topic facet to switch between financial templates', async ({ page }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences/create')

    const primary = page.getByRole('combobox', { name: 'Primary topic', exact: true })
    await primary.fill(creditCardName)
    await page.getByTestId('topic-autocomplete-item').filter({ hasText: creditCardName }).click()
    await expect(page.getByLabel('Credit score range')).toBeVisible()
    await expect(page.getByLabel('Hard inquiries in the past 12 months')).toBeVisible()
    await expect(page.getByLabel('Save these details to my financial profile')).not.toBeChecked()

    const reportFormat = page.getByTestId('experience-report-format')
    await reportFormat.selectOption({ label: 'Free-form experience' })
    await expect(page.getByLabel('What happened?')).toBeVisible()
    await expect(page.getByLabel('Credit score range')).toBeHidden()
    await reportFormat.selectOption('credit_card')
    await expect(page.getByLabel('Credit score range')).toBeVisible()

    await primary.fill(bankAccountName)
    await page.getByTestId('topic-autocomplete-item').filter({ hasText: bankAccountName }).click()
    await expect(page.getByLabel('Hard inquiries in the past 12 months')).toBeHidden()
    await expect(page.getByLabel('Account type')).toBeVisible()
  })

  test('publishes a month-precision free-form experience with the selected topics', async ({
    page,
  }) => {
    await loginAsUser(page, contributorId)
    await navigateTo(page, '/experiences/create')

    await page.getByRole('combobox', { name: 'Primary topic', exact: true }).fill(untemplatedName)
    await page.getByTestId('topic-autocomplete-item').filter({ hasText: untemplatedName }).click()
    const additionalTopics = page.getByRole('combobox', { name: 'Additional topics' })
    await additionalTopics.fill(bankAccountName)
    await page.getByTestId('topic-autocomplete-item').filter({ hasText: bankAccountName }).click()
    await page.getByRole('button', { name: 'Remove topic' }).click()
    await additionalTopics.fill(creditCardName)
    await page.getByTestId('topic-autocomplete-item').filter({ hasText: creditCardName }).click()
    await page.getByLabel('What happened?').fill('The group found a new trail')
    await page.getByLabel('Date precision').selectOption('month')
    await page.getByLabel('Date', { exact: true }).fill('2026-11')
    await page
      .getByTestId('post-form-content-textarea')
      .pressSequentially('We hiked the trail as a group.')
    await page.getByTestId('post-form-submit').click()

    await expect(page).toHaveURL(/\/experience\/[^/]+$/)
    await expect(page.getByTestId('experience-row').filter({ hasText: 'Outcome' })).toContainText(
      'The group found a new trail',
    )
    await expect(page.getByTestId('experience-row').filter({ hasText: 'Date' })).toHaveText(
      'DateNovember 2026',
    )
    const topicLabels = page.getByTestId('topic-label')
    // The page ranks topics by votes, and these two are tied, so their order is not the author's.
    await expect(topicLabels).toHaveCount(2)
    await expect(topicLabels.filter({ hasText: untemplatedName })).toBeVisible()
    await expect(topicLabels.filter({ hasText: creditCardName })).toBeVisible()
  })
})
