import { randomSuffix } from '@vouchington/playwright'
import { insertTestCard } from '../../../backend/test-helpers/entities/cards.mts'
import { insertTestRewardsProgramStatus } from '../../../backend/test-helpers/entities/rewards-program-statuses.mts'
import {
  createIndividualRewardsProgramStatus,
  createIndividualCard,
} from '../../../backend/services/individuals-households/index.mts'
import { withCleanUser, loginAsUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'

test.use({ allowErrorToasts: 'These edits deliberately conflict with existing data.' })

test.describe('French financial edits', () => {
  test.use({ locale: 'fr' })

  for (const [title, path, edit, start, end, save, message] of [
    [
      'keeps the closing date when the opening date changes in another tab',
      '/my/cards',
      'cards-row-edit-button',
      'Ouverte le',
      'Fermée le',
      'cards-edit-save-button',
      'La date de clôture ne peut pas précéder la date d’ouverture. Copiez vos modifications et rechargez la page pour vérifier les dates enregistrées.',
    ],
    [
      'keeps the status end date when the start date changes in another tab',
      '/my/rewards-program-statuses',
      'rewards-status-edit-button',
      'Depuis',
      "Jusqu'à",
      'status-list-save',
      'La date de fin ne peut pas précéder la date de début. Copiez vos modifications et rechargez la page pour vérifier les dates enregistrées.',
    ],
  ] as const) {
    const seed =
      path === '/my/cards'
        ? async (user: Awaited<ReturnType<typeof withCleanUser>>) =>
            createIndividualCard(
              user,
              user,
              await insertTestCard({ createdById: user.id, name: `Travel ${randomSuffix()}` }),
            )
        : async (user: Awaited<ReturnType<typeof withCleanUser>>) =>
            createIndividualRewardsProgramStatus(
              user,
              user,
              await insertTestRewardsProgramStatus({ createdById: user.id }),
            )

    test(title, async ({ page, withMonitoredPage }) => {
      const user = await withCleanUser(page)
      await seed(user)
      await navigateTo(page, path)
      await page.getByTestId(edit).click()
      const until = page.getByLabel(end, { exact: true })
      await until.fill('2026-07-02')
      await withMonitoredPage(async other => {
        await loginAsUser(other, user.id)
        await navigateTo(other, path)
        await other.getByTestId(edit).click()
        await other.getByLabel(start, { exact: true }).fill('2026-09-01')
        await other.getByTestId(save).click()
        await expect(other.getByTestId(edit)).toBeEnabled()
      })
      await page.getByTestId(save).click()
      await expect(page.getByText(message)).toBeVisible()
      await expect(until).toHaveValue('2026-07-02')
      await until.fill('2026-11-01')
      await page.getByTestId(save).click()
      await expect(page.getByTestId(edit)).toBeEnabled()
      await reloadPage(page)
      await page.getByTestId(edit).click()
      await expect(page.getByLabel(start, { exact: true })).toHaveValue('2026-09-01')
      await expect(until).toHaveValue('2026-11-01')
    })
  }

  test('clears a removed parent card without dropping the other edits', async ({
    page,
    withMonitoredPage,
  }) => {
    const user = await withCleanUser(page)
    for (const label of ['Parent', 'Second'])
      await createIndividualCard(
        user,
        user,
        await insertTestCard({ createdById: user.id, name: `${label} ${randomSuffix()}` }),
      )
    await navigateTo(page, '/my/cards')
    const second = page
      .getByTestId('cards-manager')
      .getByRole('listitem')
      .filter({ hasText: 'Second' })
    await second.getByTestId('cards-row-edit-button').click()
    await second.getByLabel('Note', { exact: true }).fill('Voyages')
    await second.getByRole('checkbox').click()
    const select = second.getByRole('combobox', { name: 'Utilisateur autorisé de' })
    await select.click()
    await page.getByRole('option').filter({ hasText: 'Parent' }).click()
    await withMonitoredPage(async other => {
      await loginAsUser(other, user.id)
      await navigateTo(other, '/my/cards')
      const parent = other
        .getByTestId('cards-manager')
        .getByRole('listitem')
        .filter({ hasText: 'Parent' })
      await parent.getByTestId('card-row-remove').click()
      await parent.getByTestId('card-row-confirm').click()
      await expect(parent).toHaveCount(0)
    })
    await second.getByTestId('cards-edit-save-button').click()
    await expect(
      page.getByText(
        'La carte sélectionnée n’est plus disponible. Effacez la sélection ou choisissez une autre carte.',
      ),
    ).toBeVisible()
    await expect(second.getByLabel('Note', { exact: true })).toHaveValue('Voyages')
    await select.click()
    await page.getByRole('option', { name: 'Aucun' }).click()
    await second.getByTestId('cards-edit-save-button').click()
    await expect(second.getByTestId('cards-row-edit-button')).toBeEnabled()
    await expect(second.getByText('Voyages')).toBeVisible()
    await reloadPage(page)
    await expect(second.getByText('Voyages')).toBeVisible()
    await expect(page.getByTestId('cards-row-name')).toHaveCount(1)
  })
})

async function addValuation(page: Page, amount: string) {
  const name = 'Chase Ultimate Rewards'
  await page.getByTestId('topic-autocomplete-input').fill(name)
  await page.getByTestId('topic-autocomplete-item').filter({ hasText: name }).click()
  await page.getByLabel('Valor por punto', { exact: true }).fill(amount)
  await page.getByTestId('add-valuation-form-add').click()
}

test.describe('Spanish valuation edits', () => {
  test.use({ locale: 'es' })

  test('explains a duplicate while retaining the original valuation and the new draft', async ({
    page,
  }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/rewards-program-point-valuations')
    await addValuation(page, '0,035')
    await expect(page.getByTestId('point-valuation-program-name')).toHaveCount(1)
    await reloadPage(page)
    await addValuation(page, '0,0025')
    await expect(
      page.getByText('Ya tienes una valoración para este programa. Edita la valoración existente.'),
    ).toBeVisible()
    await expect(page.getByLabel('Valor por punto', { exact: true })).toHaveValue('0,0025')
    await expect(page.getByTestId('point-valuation-program-name')).toHaveCount(1)
    await expect(page.getByText('0,035 US$ por punto')).toBeVisible()
  })
})
