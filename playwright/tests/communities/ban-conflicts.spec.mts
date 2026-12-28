import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityBan,
} from '../../../backend/test-helpers/index.mts'

test.use({ locale: 'es' })

async function seed() {
  const slug = `ban-${randomSuffix()}`
  const [owner, moderator, visitor] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
  ])
  const community = await insertTestCommunity({
    createdById: owner.id,
    name: slug,
    slug,
    visibility: 'public',
  })
  const communityId = community.id
  await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({ communityId, userId: moderator.id, role: 'moderator' })
  await insertTestCommunityBan({
    communityId,
    userId: visitor.id,
    bannedById: moderator.id,
    reason: 'Wrong person',
  })
  return { owner, moderator, visitor, path: `/communities/${slug}/settings/moderation` }
}

async function view(page: Page, userId: string, path: string) {
  await loginAsUser(page, userId)
  await navigateTo(page, path)
  await expect(page.getByTestId('community-ban-lift')).toHaveText('Levantar baneo')
}

async function lift(page: Page) {
  const response = page.waitForResponse(
    r => r.request().method() === 'DELETE' && r.url().includes('/bans/'),
  )
  await page.getByTestId('community-ban-lift').click()
  return (await response).status()
}

test('a moderator sees a competing lift in the updated ban history', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, moderator, path } = await seed()
  await view(page, owner.id, path)
  await withMonitoredPage(async other => {
    await view(other, moderator.id, path)
    expect(await lift(other)).toBe(200)
  })
  expect(await lift(page)).toBe(404)
  await expect(
    page.getByText('Este baneo ya no se puede levantar. Consulta el historial de baneos.'),
  ).toBeVisible()
  await expect(page.getByTestId('community-ban-row')).toContainText('Levantado')
  await expect(page.getByTestId('community-ban-lift')).toBeHidden()
  await expect(page.getByText('Levantar todos los baneos', { exact: true })).toBeHidden()
})

test('a lifted ban drops out of active bans and preserves the unsent appeal for copying', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, visitor, path } = await seed()
  await loginAsUser(page, visitor.id)
  await navigateTo(page, '/my/bans')
  await expect(page.getByRole('heading', { name: 'Mis baneos' })).toBeVisible()
  await page.getByTestId('appeal-dialog-trigger').click()
  const form = page.getByTestId('appeal-form')
  await form.getByRole('combobox').click()
  await page.getByTestId('appeal-reason-option-incorrect_facts').click()
  const statement = 'Me han confundido con otra persona en el grupo.'
  await form.getByRole('textbox').fill(statement)
  await withMonitoredPage(async other => {
    await view(other, owner.id, path)
    expect(await lift(other)).toBe(200)
  })
  await page.getByTestId('appeal-submit-button').click()
  await expect(
    page.getByText(
      'Este baneo ya no se puede apelar. No se envió tu declaración. Puedes copiarla a continuación.',
    ),
  ).toBeVisible()
  await expect(page.getByTestId('my-bans-empty')).toHaveText(
    'No tienes baneos activos en ninguna comunidad.',
  )
  await expect(form).toBeHidden()
  const copy = page.getByRole('textbox', { name: 'Declaración' })
  await expect(copy).toHaveValue(statement)
  await expect(copy).not.toBeEditable()
  await page.getByTestId('my-bans-page').getByRole('button', { name: 'Cerrar' }).click()
  await expect(copy).toBeHidden()
})
