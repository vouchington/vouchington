import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { createSiteModeratorUser, loginAsUser } from '../../helpers/auth.mts'
import { seedReviewDispute } from '../../helpers/seed-review-dispute.mts'

// Seeded multi-topic review for dispute testing
let smModeratorId = ''
let seed: Awaited<ReturnType<typeof seedReviewDispute>>

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  seed = await seedReviewDispute()
})

test.describe('Review Disputes - member history', () => {
  test('members opening the staff queue reach My Disputes', async ({ page }) => {
    await loginAsUser(page, seed.reviewerId)
    await navigateTo(page, '/disputes')
    await expect(page).toHaveURL('/my/disputes')
    await expect(page.getByTestId('disputes-list')).toBeVisible()
    await expect(page.getByTestId('member-dispute-row').first()).toBeVisible()
  })

  test("my disputes page shows the reviewer's seeded dispute", async ({ page }) => {
    await loginAsUser(page, seed.reviewerId)
    await navigateTo(page, '/my/disputes')
    await expect(page.getByTestId('disputes-list')).toBeVisible()
    await expect(page.getByTestId('member-dispute-row').first()).toBeVisible()
  })
})

test.describe('Admin - topic claims and dispute queue', () => {
  test.use({ storageState: AUTH_STATE })

  test('admin topic claims page renders', async ({ page }) => {
    await navigateTo(page, '/admin/topic-claims')
    const review = page
      .getByTestId('topic-claim-review')
      .filter({ hasText: seed.verificationClaimEvidence })
    await expect(page.getByTestId('admin-topic-claims')).toBeVisible()
    await expect(review).toBeVisible()
    await expect(review.getByTestId('claim-approve')).toBeVisible()
    await expect(review.getByTestId('claim-reject')).toBeVisible()
  })

  test('admin disputes queue shows staff row when disputes exist', async ({ page }) => {
    await navigateTo(page, '/disputes')
    await expect(page.getByTestId('disputes-heading')).toBeVisible()
    await expect(page.getByTestId('disputes-list')).toBeVisible()
    // A dispute was seeded in the module-level beforeAll — this assertion is now deterministic
    const disputeRow = page.getByTestId('dispute-row').filter({ hasText: seed.disputedReviewTitle })
    await expect(disputeRow).toBeVisible()
    await expect(disputeRow.getByTestId('dispute-context')).toBeVisible()
    // Drafts and staff controls load from the detail route when the row is opened via keyboard
    const opener = disputeRow.getByTestId('dispute-open')
    await opener.focus()
    await opener.press('Enter')
    const dialog = page.getByTestId('dispute-detail-dialog')
    await expect(dialog.getByTestId('dispute-detail')).toBeVisible()
    await expect(dialog.getByTestId('dispute-public-response')).toBeVisible()
    await expect(dialog.getByTestId('dispute-row-re-run-ai')).toBeVisible()
    await expect(dialog.getByTestId('dispute-approve')).toBeVisible()
    await expect(dialog.getByTestId('dispute-send')).toBeVisible()
    await expect(dialog.getByTestId('dispute-annotate')).toBeVisible()
    await expect(dialog.getByTestId('dispute-remove')).toBeVisible()
    await expect(dialog.getByTestId('dispute-dismiss')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()
  })
})

test.describe('Disputes — Site Moderator staff queue', () => {
  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const moderator = await createSiteModeratorUser()
    smModeratorId = moderator.id
  })

  test('site moderator sees staff dispute-row on /disputes', async ({ page }) => {
    await loginAsUser(page, smModeratorId)
    await navigateTo(page, '/disputes')
    await expect(page.getByTestId('disputes-list')).toBeVisible()
    // A dispute was seeded in the module-level beforeAll
    const disputeRow = page.getByTestId('dispute-row').filter({ hasText: seed.disputedReviewTitle })
    await expect(disputeRow).toBeVisible()
    await disputeRow.getByTestId('dispute-open').click()
    const dialog = page.getByTestId('dispute-detail-dialog')
    await expect(dialog.getByTestId('dispute-approve')).toBeVisible()
    await expect(dialog.getByTestId('dispute-dismiss')).toBeVisible()
  })
})

test.describe('Review page - pending dispute', () => {
  test('review detail page renders the deterministic disputed review', async ({ page }) => {
    await loginAsUser(page, seed.reviewerId)
    await navigateTo(page, `/review/${seed.disputedReviewId}`)
    await expect(page.locator('main')).toBeVisible()
    await expect(page.getByTestId('post-detail-content')).toBeVisible()
  })
})

test.describe('Topic claim form states', () => {
  test('unclaimed topic renders a claim form', async ({ page }) => {
    await loginAsUser(page, seed.reviewerId)
    await navigateTo(page, `/topic-claims/${seed.claimFormTopicSlug}`)

    await expect(page.getByTestId('claim-topic-form')).toBeVisible()
    await expect(page.getByTestId('claim-submit')).toBeVisible()
  })

  test('claimed topic renders its domain verification panel', async ({ page }) => {
    await loginAsUser(page, seed.reviewerId)
    await navigateTo(page, `/topic-claims/${seed.verificationTopicSlug}`)

    await expect(page.getByTestId('domain-verification-panel')).toBeVisible()
    await expect(page.getByRole('tab', { name: 'DNS TXT Record' })).toBeVisible()
    await expect(page.getByTestId('domain-tabs-generate-verification-token')).toBeVisible()
  })

  test('claimed topic without a hostname renders manual evidence', async ({ page }) => {
    await loginAsUser(page, seed.reviewerId)
    await navigateTo(page, `/topic-claims/${seed.manualClaimTopicSlug}`)

    await expect(page.getByTestId('domain-verification-panel')).toBeVisible()
    await expect(page.getByTestId('evidence-textarea')).toBeVisible()
    await expect(page.getByTestId('domain-tabs-submit-for-review')).toBeVisible()
  })

  test.describe('Failed domain verification', () => {
    test('domain verification exposes its backend failure', async ({ page }) => {
      await loginAsUser(page, seed.reviewerId)
      await page.route(
        `**/api/v1/topics/${seed.verificationTopicSlug}/claims/${seed.verificationClaimId}/domain-verification`,
        route =>
          route.fulfill({
            status: 422,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Verification record was not found.' }),
          }),
      )
      await navigateTo(page, `/topic-claims/${seed.verificationTopicSlug}`)
      await page.getByTestId('domain-tabs-generate-verification-token').click()
      await expect(page.getByTestId('verification-token-instructions-copy-dns-value')).toBeVisible()
      await expect(page.getByTestId('verify-domain')).toBeVisible()
      await page.getByRole('tab', { name: /well.known file/i }).click()
      await expect(page.getByTestId('verification-token-instructions-verify-now')).toBeVisible()
      await page.getByRole('tab', { name: 'DNS TXT Record' }).click()
      await page.getByTestId('verify-domain').click()
      await expect(page.getByTestId('verification-error')).toContainText(
        'Verification record was not found.',
      )
    })
  })
})
