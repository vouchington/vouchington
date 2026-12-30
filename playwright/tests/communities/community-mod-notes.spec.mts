import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'

let ownerUserId = ''
let moderatorUserId = ''
let memberUserId = ''
let communitySlug = ''
let communityId = ''
let suffix = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  suffix = randomSuffix()

  const owner = await createTestUser({ username: `mod-notes-owner-${suffix}` })
  if (!owner) throw new Error('Failed to create owner')
  ownerUserId = owner.id

  const moderator = await createTestUser({ username: `mod-notes-mod-${suffix}` })
  if (!moderator) throw new Error('Failed to create moderator')
  moderatorUserId = moderator.id

  const member = await createTestUser({ username: `mod-notes-member-${suffix}` })
  if (!member) throw new Error('Failed to create member')
  memberUserId = member.id

  communitySlug = `mod-notes-community-${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    visibility: 'public',
    slug: communitySlug,
  })

  communityId = community.id
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: moderator.id,
    role: 'moderator',
  })
  await insertTestCommunityMember({ communityId: community.id, userId: member.id })
})

async function createNotesMember() {
  const member = await createTestUser({ username: `notes-focus-${randomSuffix()}` })
  if (!member) throw new Error('Failed to create member')
  await insertTestCommunityMember({ communityId, userId: member.id })
  return member
}

test.describe('Community Mod Notes — Community Owner', () => {
  test.use({ locale: 'es' })

  test('owner can add a note and reconcile a competing deletion without losing a draft', async ({
    page,
    withMonitoredPage,
  }) => {
    const member = await createNotesMember()
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, `/communities/${communitySlug}/members`)

    const memberRow = page.locator(`[data-community-member-id="${member.id}"]`)
    await expect(memberRow).toBeVisible()

    const trigger = memberRow.getByTestId('user-mod-notes-trigger')
    await expect(trigger).toBeVisible()
    await trigger.click()

    await expect(page.getByTestId('user-mod-notes-panel')).toBeVisible()

    const noteBody = `Owner note ${suffix}`
    await page.getByTestId('mod-note-body').pressSequentially(noteBody)
    await page.getByTestId('mod-note-submit').click()

    const note = page.getByTestId('mod-note-item').filter({ hasText: noteBody })
    await expect(note).toBeVisible()
    const draft = page.getByTestId('mod-note-body')
    await draft.fill('Follow up tomorrow')
    await withMonitoredPage(async other => {
      await loginAsUser(other, moderatorUserId)
      await navigateTo(other, `/communities/${communitySlug}/members`)
      await other
        .locator(`[data-community-member-id="${member.id}"]`)
        .getByTestId('user-mod-notes-trigger')
        .click()
      const otherNote = other.getByTestId('mod-note-item').filter({ hasText: noteBody })
      await otherNote.getByTestId('mod-note-delete').click()
      await expect(otherNote).not.toBeAttached()
    })
    await note.getByTestId('mod-note-delete').press('Enter')
    await expect(page.getByText('Esta nota ya se eliminó.')).toBeVisible()
    await expect(note).not.toBeAttached()
    await expect(
      page.getByTestId('user-mod-notes-panel').getByText('Notas del moderador', { exact: true }),
    ).toBeFocused()
    await expect(draft).toHaveValue('Follow up tomorrow')
  })
})

test('keyboard deletion moves to a neighboring note or the title and respects a focused draft', async ({
  page,
}) => {
  const member = await createNotesMember()
  await loginAsUser(page, ownerUserId)
  await navigateTo(page, `/communities/${communitySlug}/members`)
  const trigger = page
    .locator(`[data-community-member-id="${member.id}"]`)
    .getByTestId('user-mod-notes-trigger')
  await expect(trigger).toBeEnabled()
  await trigger.click()
  const panel = page.getByTestId('user-mod-notes-panel')
  const draft = panel.getByTestId('mod-note-body')
  const notes = panel.getByTestId('mod-note-item')
  for (const body of ['First note', 'Slow note', 'Last note']) {
    await draft.pressSequentially(body)
    await panel.getByTestId('mod-note-submit').press('Enter')
    await expect(notes.filter({ hasText: body })).toBeVisible()
    await expect(draft).toHaveValue('')
  }
  await notes.filter({ hasText: 'Last note' }).getByTestId('mod-note-delete').press('Enter')
  const slow = notes.filter({ hasText: 'Slow note' })
  await expect(slow).toBeFocused()
  const path = `**/api/v1/users/${member.id}/mod-notes/*`
  const gate = Promise.withResolvers<void>()
  await page.route(
    path,
    async route => {
      await gate.promise
      await route.continue()
    },
    { times: 1 },
  )
  try {
    const request = page.waitForRequest(path)
    await slow.getByTestId('mod-note-delete').press('Enter')
    await request
    await draft.pressSequentially('Follow up')
  } finally {
    gate.resolve()
  }
  await expect(slow).not.toBeAttached()
  await expect(draft).toBeFocused()
  await expect(draft).toHaveValue('Follow up')
  await notes.getByTestId('mod-note-delete').press('Enter')
  await expect(notes).toHaveCount(0)
  await expect(panel.getByText('Moderator Notes', { exact: true })).toBeFocused()
})

test.describe('Community Mod Notes — Community Moderator', () => {
  test('moderator can add a community-scoped mod note on the members page', async ({ page }) => {
    await loginAsUser(page, moderatorUserId)
    await navigateTo(page, `/communities/${communitySlug}/members`)

    const memberRow = page.locator(`[data-community-member-id="${memberUserId}"]`)
    await expect(memberRow).toBeVisible()

    const trigger = memberRow.getByTestId('user-mod-notes-trigger')
    await expect(trigger).toBeVisible()
    await trigger.click()

    await expect(page.getByTestId('user-mod-notes-panel')).toBeVisible()

    const noteBody = `Moderator note ${suffix}`
    await page.getByTestId('mod-note-body').pressSequentially(noteBody)
    await page.getByTestId('mod-note-submit').click()

    await expect(page.getByTestId('mod-note-item').filter({ hasText: noteBody })).toBeVisible()
  })
})
