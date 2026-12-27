import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import {
  createTestUser,
  insertTestTopic,
  insertTestTopicClaim,
} from '../../../backend/test-helpers/index.mts'
import { randomSuffix } from '@vouchington/playwright'

test('keyboard decisions keep focus in the pending and verified claim lists', async ({ page }) => {
  const staff = await createTestUser({ administrator: true })
  const member = await createTestUser()
  const suffix = randomSuffix()
  const slug = `orchard-${suffix}`
  for (const name of ['Harbour', 'Market', 'Orchard']) {
    const topicId = await insertTestTopic({
      name: `${name} ${suffix}`,
      slug: `${name.toLowerCase()}-${suffix}`,
      createdById: staff.id,
    })
    await insertTestTopicClaim({
      topicId,
      claimantUserId: member.id,
      evidence: `${name} ownership record ${suffix}`,
    })
  }
  await loginAsUser(page, member.id)
  await navigateTo(page, `/topic-claims/${slug}`)
  await expect(page.getByText(`Orchard ownership record ${suffix}`)).toBeVisible()
  await loginAsUser(page, staff.id)
  await navigateTo(page, '/admin/topic-claims')
  const rows = page.getByTestId('topic-claim-review')
  const orchard = rows.filter({ hasText: `Orchard ownership record ${suffix}` })
  const market = rows.filter({ hasText: `Market ownership record ${suffix}` })
  const harbour = rows.filter({ hasText: `Harbour ownership record ${suffix}` })
  await orchard.getByRole('textbox').fill('Please provide a dated letter.')
  await page.keyboard.press('Tab')
  await expect(orchard.getByTestId('claim-reject')).toBeFocused()
  const rejectNeighbor = await orchard.evaluate(node =>
    node.nextElementSibling?.getAttribute('data-focus-row'),
  )
  await page.keyboard.press('Enter')
  await expect(orchard).toHaveCount(0)
  await expect(rows.and(page.locator(':focus'))).toHaveAttribute('data-focus-row', rejectNeighbor!)
  await market.getByTestId('claim-approve').focus()
  await expect(market.getByTestId('claim-approve')).toBeFocused()
  const approveNeighbor = await market.evaluate(node =>
    node.nextElementSibling?.getAttribute('data-focus-row'),
  )
  await page.keyboard.press('Enter')
  await expect(market).toHaveCount(0)
  await expect(rows.and(page.locator(':focus'))).toHaveAttribute('data-focus-row', approveNeighbor!)
  await harbour.getByTestId('claim-approve').focus()
  await page.keyboard.press('Enter')
  await expect(harbour).toHaveCount(0)
  await navigateTo(page, '/admin/topic-claims?verified_only=true')
  await expect(market).toBeVisible()
  await market.getByRole('textbox').fill('Ownership changed.')
  await page.keyboard.press('Tab')
  await expect(market.getByTestId('claim-revoke')).toBeFocused()
  const revokeNeighbor = await market.evaluate(node =>
    node.nextElementSibling?.getAttribute('data-focus-row'),
  )
  await page.keyboard.press('Enter')
  await expect(rows.and(page.locator(':focus'))).toHaveAttribute('data-focus-row', revokeNeighbor!)
  await loginAsUser(page, member.id)
  await navigateTo(page, `/topic-claims/${slug}`)
  await expect(page.getByText('Please provide a dated letter.')).toBeVisible()
})
