import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page, type WithMonitoredPage } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityApplication,
  insertTestCommunityInvite,
} from '../../../backend/test-helpers/index.mts'

test.use({
  locale: 'es',
  allowErrorToasts: 'Check localized feedback after a membership changes in another browser.',
})

async function seed(visibility: 'public' | 'private') {
  const slug = `club-${randomSuffix()}`
  const [owner, visitor] = await Promise.all([createTestUser(), createTestUser()])
  const community = await insertTestCommunity({
    createdById: owner.id,
    name: slug,
    slug,
    visibility,
  })
  const communityId = community.id
  await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
  return { owner, visitor, communityId, path: `/communities/${slug}` }
}

async function leave(page: Page, withMonitoredPage: WithMonitoredPage, archive: boolean) {
  const { owner, visitor, communityId, path } = await seed('public')
  await insertTestCommunityMember({ communityId, userId: visitor.id, role: 'member' })
  await loginAsUser(page, visitor.id)
  await navigateTo(page, path)
  const button = page.getByTestId('join-button-leave')
  await expect(button).toBeVisible()
  await withMonitoredPage(async other => {
    await loginAsUser(other, archive ? owner.id : visitor.id)
    const response = archive
      ? await apiRequest(other, 'PATCH', `/api/v1${path}`, { archive: true })
      : await apiRequest(other, 'DELETE', `/api/v1${path}/members`)
    expect(response.ok()).toBe(true)
  })
  await button.press('Enter')
  await expect(page.locator('[data-sonner-toast]').first()).toContainText(
    'No se pudo salir de esta comunidad.',
  )
  await expect(button).toBeHidden()
}

test('a second departure refreshes the membership and count', async ({
  page,
  withMonitoredPage,
}) => {
  await leave(page, withMonitoredPage, false)
  await expect(page.getByTestId('community-join-button')).toBeVisible()
  await expect(page.getByTestId('community-header-metrics')).toContainText('1 miembro')
})

test('leaving an archived community shows the archive notice', async ({
  page,
  withMonitoredPage,
}) => {
  await leave(page, withMonitoredPage, true)
  await expect(page.getByTestId('community-header')).toContainText(
    'Archivada. Esta comunidad es de solo lectura.',
  )
})

test('revoking an invitation in another browser retires both actions', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, visitor, communityId, path } = await seed('private')
  const invite = await insertTestCommunityInvite({
    communityId,
    invitedById: owner.id,
    invitedUserId: visitor.id,
  })
  await loginAsUser(page, visitor.id)
  await navigateTo(page, `/communities/invite/id-${invite.id}`)
  const accept = page.getByTestId('invite-redemption-redeem')
  await expect(accept).toBeEnabled()
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    await navigateTo(other, `${path}/settings/invites`)
    const revoke = other.getByTestId('invite-item-revoke')
    await revoke.click()
    await expect(revoke).toBeHidden()
  })
  await accept.press('Enter')
  await expect(
    page.getByRole('heading', { name: 'Esta invitación ya no está disponible.' }),
  ).toBeFocused()
  await expect(accept).toBeHidden()
})

test('a competing approval updates the pending rejection and member count', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, visitor, communityId, path } = await seed('private')
  const moderator = await createTestUser()
  await insertTestCommunityMember({ communityId, userId: moderator.id, role: 'moderator' })
  await insertTestCommunityApplication({
    communityId,
    userId: visitor.id,
    message: 'Me gustan los libros.',
  })
  const review = async (p: Page, id: string) => {
    await loginAsUser(p, id)
    await navigateTo(p, `${path}/settings/applications`)
    await expect(p.getByTestId('application-review-approve')).toBeVisible()
  }
  await review(page, moderator.id)
  await page.getByTestId('application-review-reject').click()
  await page.getByRole('textbox').fill('Necesitamos una respuesta más detallada.')
  await withMonitoredPage(async other => {
    await review(other, owner.id)
    await other.getByTestId('application-review-approve').click()
    await expect(other.getByText('Aprobado', { exact: true })).toBeVisible()
  })
  const reject = page.getByTestId('application-review-confirm-reject')
  await reject.click()
  await expect(
    page.getByText('No se pudo guardar esta decisión. Comprueba el estado actual de la solicitud.'),
  ).toBeVisible()
  await expect(page.getByText('Aprobado', { exact: true })).toBeVisible()
  await expect(reject).toBeHidden()
  await expect(page.getByTestId('community-header-metrics')).toContainText('3 miembros')
})

test('a declined invitation retires the owner’s stale revoke action and copy link', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, path } = await seed('private')
  const username = `guest-${randomSuffix()}`
  const recipient = await createTestUser({ username })
  await loginAsUser(page, owner.id)
  await navigateTo(page, `${path}/settings/invites`)
  const field = page.getByLabel('O nombre de usuario')
  await expect(field).toBeEnabled()
  await field.pressSequentially(username)
  const sent = page.waitForResponse(
    r => r.request().method() === 'POST' && r.url().endsWith('/invites') && r.ok(),
  )
  await page.getByTestId('community-invites-send-button').click()
  const { community_invite: invite } = (await (await sent).json()) as {
    community_invite: { id: string }
  }
  const copy = page.getByRole('button', { name: 'Copiar enlace' })
  const revoke = page.getByTestId('invite-item-revoke')
  await expect(copy).toBeEnabled()
  await expect(revoke).toBeEnabled()

  // A failed send must leave the original, still usable invitation available to copy.
  const originalLink = page.getByText(/\/communities\/invite\//)
  const link = await originalLink.innerText()
  await field.pressSequentially(`unknown-${randomSuffix()}`)
  const rejected = page.waitForResponse(
    r => r.request().method() === 'POST' && r.url().endsWith('/invites') && r.status() === 404,
  )
  await page.getByTestId('community-invites-send-button').click()
  await rejected
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
  await expect(originalLink).toHaveText(link)
  await expect(copy).toBeEnabled()

  await withMonitoredPage(async other => {
    await loginAsUser(other, recipient.id)
    await navigateTo(other, `/communities/invite/id-${invite.id}`)
    const decline = other.getByRole('button', { name: /Decline|Rechazar/ })
    await expect(decline).toBeEnabled()
    const decision = other.waitForResponse(
      r => r.request().method() === 'POST' && r.url().endsWith('/invite-decisions') && r.ok(),
    )
    await decline.click()
    await decision
  })
  await revoke.press('Enter')
  await expect(
    page.getByRole('alert').filter({ hasText: 'Esta invitación ya no está disponible.' }),
  ).toBeVisible()
  await expect(page.getByText('Rechazado', { exact: true })).toBeVisible()
  await expect(copy).toBeHidden()
  await expect(revoke).toBeHidden()
})
