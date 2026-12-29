import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  createTestGroupConversation,
  createTestModmailThread,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page, type WithMonitoredPage } from '../../helpers/test.mts'

async function createThread(kind: 'group' | 'modmail' | 'resolved') {
  const suffix = randomSuffix()
  const [owner, member] = await Promise.all([
    createTestUser({ username: `owner${suffix}` }),
    createTestUser({ username: `member${suffix}` }),
  ])
  if (!owner || !member) throw new Error('Could not create participants')
  if (kind === 'group') {
    const friend = await createTestUser({ username: `friend${suffix}` })
    if (!friend) throw new Error('Could not create third participant')
    const thread = await createTestGroupConversation({
      createdById: owner.id,
      memberUserIds: [member.id, friend.id],
    })
    const path = `/messages/${thread.id}`
    return { owner, member, path, ownerPath: path }
  }
  const slug = `mail${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    name: `Community ${suffix}`,
    slug,
    visibility: 'public',
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({ communityId: community.id, userId: member.id, role: 'member' })
  const thread = await createTestModmailThread({
    communityId: community.id,
    subjectUserId: member.id,
    modUserId: owner.id,
  })
  return {
    owner,
    member,
    path: `/messages/modmail/${slug}/${thread.id}`,
    ownerPath: `/communities/${slug}/settings/moderation/modmail/${thread.id}`,
  }
}

async function exchange(
  kind: 'group' | 'modmail' | 'resolved',
  page: Page,
  withMonitoredPage: WithMonitoredPage,
) {
  const { member, owner, path, ownerPath } = await createThread(kind)
  const inputId = kind === 'group' ? 'dm-compose-input' : 'modmail-compose-input'
  const sendId = kind === 'group' ? 'dm-send-button' : 'modmail-send-button'
  const timelineId = kind === 'group' ? 'dm-thread-messages' : 'modmail-thread-messages'
  const draft = 'What time are we meeting?'
  const answer = 'Meet at noon tomorrow'
  await loginAsUser(page, member.id)
  await navigateTo(page, path)
  const input = page.getByTestId(inputId)
  await input.fill(draft)
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    await navigateTo(other, ownerPath)
    await other.getByTestId(inputId).fill(answer)
    const posted = other.waitForResponse(
      response => response.request().method() === 'POST' && response.url().endsWith('/messages'),
    )
    await other.getByTestId(sendId).click()
    expect((await posted).status()).toBe(201)
    await expect(other.getByTestId(timelineId)).toContainText(answer)
    if (kind === 'resolved') {
      await other.getByTestId('modmail-resolve-button').click()
      await expect(other.getByTestId('modmail-resolve-button')).toBeHidden()
    }
  })
  const refresh = page.waitForRequest(
    request => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/messages'),
  )
  await page.getByTestId(sendId).click()
  expect(new URL((await refresh).url()).searchParams.get('consistency')).toBe('primary')
  const timeline = page.getByTestId(timelineId)
  await expect(timeline.getByText(answer, { exact: true })).toHaveCount(1)
  return { input, timeline, draft }
}
async function checkSent(
  kind: 'group' | 'modmail',
  page: Page,
  withMonitoredPage: WithMonitoredPage,
) {
  const { input, timeline, draft } = await exchange(kind, page, withMonitoredPage)
  await expect(timeline.getByText(draft, { exact: true })).toHaveCount(1)
  const text = await timeline.innerText()
  expect(text.indexOf('Meet at noon tomorrow')).toBeLessThan(text.indexOf(draft))
  return input
}

test('group DM shows the intervening answer after sending', async ({ page, withMonitoredPage }) => {
  const input = await checkSent('group', page, withMonitoredPage)
  await expect(input).toHaveValue('')
})

test('modmail shows the intervening answer after sending', async ({ page, withMonitoredPage }) => {
  const input = await checkSent('modmail', page, withMonitoredPage)
  await expect(input).toHaveValue('')
})

test('resolution shows the closing answer and retains the unsent draft', async ({
  page,
  withMonitoredPage,
}) => {
  const { input, timeline, draft } = await exchange('resolved', page, withMonitoredPage)
  await expect(input).toHaveValue(draft)
  await expect(input).not.toBeEditable()
  await expect(timeline).not.toContainText(draft)
})
