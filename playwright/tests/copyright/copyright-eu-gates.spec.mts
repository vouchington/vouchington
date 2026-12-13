import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test as base, type Locator, type Page } from '../../helpers/test.mts'
import { PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS } from '../../helpers/browser-state.mts'
import {
  assertNoHorizontalScroll,
  resetAnonymousBrowserStateBeforeNavigation,
} from 'vouchington-tooling/playwright'
import { loginAsMfaUser, loginAsUser } from '../../helpers/auth.mts'
import { revealOwnedQueueItem } from '../../helpers/copyright-queue.mts'
import {
  approveJurisdictionPolicy,
  createTerritorialUsers,
  seedDeterminedTerritorialNotice,
  seedPendingTerritorialNotice,
  type TerritorialUsers,
} from '../../../backend/test-helpers/services/copyright-notices/territorial-routes.mts'
import { seedTerritorialRedress } from '../../../backend/test-helpers/copyright-territorial-redress-seed.mts'
import {
  recordEuDisputeSettlementOutcome,
  recordEuDisputeSettlementReferral,
} from '../../../backend/services/copyright-notices/eu-dispute-settlement.mts'
import { withdrawCopyrightJurisdictionPolicyApproval } from '../../../backend/services/copyright-notices/jurisdiction-policy.mts'
import { beginTransaction } from '../../../backend/data-stores/psql/index.mts'

// The server renders intake from the global set of active approvals. Approved tests
// can overlap, but the blocked deep link needs that set empty across both page loads.
const test = base.extend<{ actors: TerritorialUsers }>({
  actors: async ({ page: _page }, use) => {
    const actors = await createTerritorialUsers()
    await using lock = await beginTransaction()
    await lock(
      "/* approvedEuIntake */ SELECT pg_advisory_xact_lock_shared(hashtext('playwright:eu-intake'))",
    )
    const approval = await approveJurisdictionPolicy(actors.administrator, 'eu_dsa')
    try {
      await use(actors)
    } finally {
      await withdrawCopyrightJurisdictionPolicyApproval(actors.administrator, approval.id)
    }
  },
})

test.describe('EU copyright navigation with unapproved intake', () => {
  test('blocked EU filing leaves browser history usable and keeps the US form available', async ({
    page,
  }) => {
    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await using lock = await beginTransaction()
    await lock(
      "/* blockedEuIntake */ SELECT pg_advisory_xact_lock(hashtext('playwright:eu-intake'))",
    )
    await navigateTo(page, '/copyright')
    await expect(
      page.getByRole('link', { name: 'Submit an EU copyright notice', exact: true }),
    ).toHaveCount(0)
    // ast-grep-ignore: playwright-no-mid-test-navigation -- direct navigation to the gated /copyright/eu-notices/new deep link after visiting /copyright is the feature under test (the UI intentionally hides the link when unapproved and the test asserts page.goBack() still returns to /copyright)
    await navigateTo(page, '/copyright/eu-notices/new')
    await expect(page).toHaveURL(/\/copyright\/eu-notices\/new$/)
    await expect(page.getByTestId('copyright-eu-notice-form')).toHaveCount(0)
    await expect(page.getByTestId('copyright-eu-guest-receipt')).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(/\/copyright$/)
    await page.getByRole('link', { name: 'Submit a copyright notice', exact: true }).click()
    await expect(page).toHaveURL(/\/copyright\/notices\/new$/)
    await expect(page.getByTestId('copyright-notice-form')).toBeVisible()
  })

  test('a complaint navigation cannot expose case controls before sign-in and the login input hydrates', async ({
    page,
  }) => {
    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    const noticeId = crypto.randomUUID()
    await navigateTo(page, `/copyright/notices/${noticeId}/complaint`)
    await expect(page).toHaveURL(/\/login(?:\?|$)/)
    await expect(page.getByTestId('copyright-eu-complaint-form')).toHaveCount(0)
    await expect(page.getByTestId('copyright-eu-notice-detail')).toHaveCount(0)
    await expect(page.getByTestId('copyright-eu-dispute-settlements')).toHaveCount(0)
    const email = page.getByTestId('login-email-input')
    await expect(email).toBeEditable()
    await email.pressSequentially('copyright-navigation@example.test')
    await expect(email).toHaveValue('copyright-navigation@example.test')
  })
})

test.describe('EU copyright controls with an approved policy', () => {
  async function openStaffCase(page: Page, noticeId: string, actors: TerritorialUsers) {
    await loginAsMfaUser(page, actors.staff.id)
    await navigateTo(page, '/copyright/review-queue')
    const item = page
      .getByTestId('copyright-staff-case')
      .and(page.locator(`[data-notice-id="${noticeId}"]`))
    await revealOwnedQueueItem(page, item, '/api/v1/copyright-notices/review-queue')
    return item
  }

  /** The posters, claimants, complaints and settlements open from the summary card in a dialog. */
  async function openCaseDetails(page: Page, item: Locator) {
    await item.getByTestId('copyright-staff-territorial-open-details').click()
    const dialog = page.getByTestId('copyright-staff-territorial-details-dialog')
    await expect(dialog).toBeVisible()
    return dialog
  }

  test('the EU notice form is offered without horizontal overflow at 390px', async ({
    page,
    actors: _actors,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, '/copyright/eu-notices/new')
    await expect(page.getByRole('main')).toHaveCount(1)
    await expect(page).toHaveTitle(/EU copyright notice/)
    await expect(page.getByTestId('copyright-eu-notice-form-submit')).toBeAttached()
    await assertNoHorizontalScroll(page)
  })

  test('the notifier can complain about a decision without horizontal overflow at 390px', async ({
    page,
    actors,
  }) => {
    const noticeId = await seedDeterminedTerritorialNotice('eu_dsa', actors)
    await page.setViewportSize({ width: 390, height: 844 })
    await loginAsUser(page, actors.claimant.id)
    await navigateTo(page, `/copyright/notices/${noticeId}/complaint`)
    await expect(page.getByRole('main')).toHaveCount(1)
    await expect(page).toHaveTitle(/Copyright decision complaint/)
    await expect(page.getByTestId('copyright-eu-complaint-form-submit')).toBeAttached()
    await assertNoHorizontalScroll(page)
  })

  test('staff can record a failed acknowledgment or a first decision', async ({ page, actors }) => {
    const noticeId = await seedPendingTerritorialNotice('eu_dsa', actors.claimant)
    const item = await openStaffCase(page, noticeId, actors)
    await expect(item.getByTestId('copyright-staff-territorial-record-failure')).toBeAttached()
    await expect(item.getByTestId('copyright-staff-territorial-decision-submit')).toBeAttached()
  })

  test('staff can review a complaint and refer a dispute', async ({ page, actors }) => {
    const { noticeId } = await seedTerritorialRedress('eu_dsa', actors)
    const item = await openStaffCase(page, noticeId, actors)
    const dialog = await openCaseDetails(page, item)
    await expect(
      dialog.getByTestId('copyright-staff-territorial-complaint-review-submit'),
    ).toBeAttached()
    await expect(
      dialog.getByTestId('copyright-staff-territorial-dispute-referral-submit'),
    ).toBeAttached()
  })

  test('staff can record a dispute outcome', async ({ page, actors }) => {
    const { noticeId } = await seedTerritorialRedress('eu_dsa', actors)
    await recordEuDisputeSettlementReferral(actors.staff, noticeId, {
      bodyName: 'Dispute body',
      referredAt: new Date(),
      referredByParty: 'notifier',
      referredByUserId: actors.claimant.id,
    })
    const item = await openStaffCase(page, noticeId, actors)
    const dialog = await openCaseDetails(page, item)
    await expect(
      dialog.getByTestId('copyright-staff-territorial-dispute-record-submit'),
    ).toBeAttached()
  })

  test('staff can record that a favorable dispute outcome was implemented', async ({
    page,
    actors,
  }) => {
    const { noticeId } = await seedTerritorialRedress('eu_dsa', actors)
    const referredAt = new Date()
    const referral = await recordEuDisputeSettlementReferral(actors.staff, noticeId, {
      bodyName: 'Dispute body',
      referredAt,
      referredByParty: 'notifier',
      referredByUserId: actors.claimant.id,
    })
    await recordEuDisputeSettlementOutcome(actors.staff, noticeId, referral.id, {
      result: 'decided_for_recipient',
      decidedAt: referredAt,
    })
    const item = await openStaffCase(page, noticeId, actors)
    const dialog = await openCaseDetails(page, item)
    await expect(
      dialog.getByTestId('copyright-staff-territorial-dispute-implementation-submit'),
    ).toBeAttached()
  })
})
