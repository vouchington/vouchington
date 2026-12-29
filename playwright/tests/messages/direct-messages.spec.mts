import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  createTestDirectConversation,
  createTestDirectMessage,
} from '../../../backend/test-helpers/index.mts'

let user1Id = ''
let user2Id = ''
let conversationId = ''
let paginatedConversationId = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()

  const user1 = await createTestUser({ username: `dm-user1-${suffix}` })
  if (!user1) throw new Error('Failed to create user1')
  user1Id = user1.id

  const user2 = await createTestUser({ username: `dm-user2-${suffix}` })
  if (!user2) throw new Error('Failed to create user2')
  user2Id = user2.id

  const conversation = await createTestDirectConversation({ user1Id, user2Id })
  conversationId = conversation.id

  await createTestDirectMessage({
    conversationId,
    createdById: user2Id,
    bodyText: `Hello from user2 ${suffix}`,
  })

  // Create a conversation with 51 messages to trigger the load-more button
  const paginatedConv = await createTestDirectConversation({ user1Id, user2Id })
  paginatedConversationId = paginatedConv.id
  await Promise.all(
    Array.from({ length: 51 }, (_, i) =>
      createTestDirectMessage({
        conversationId: paginatedConversationId,
        createdById: user2Id,
        bodyText: `Message ${i + 1} of 51`,
      }),
    ),
  )
})

test.describe('Direct Messages inbox', () => {
  test('shows the inbox page and conversation item', async ({ page }) => {
    await loginAsUser(page, user1Id)
    await navigateTo(page, '/messages')

    await expect(page.getByTestId('messages-inbox')).toBeVisible()
    await expect(page.getByTestId('messages-inbox-item').first()).toBeVisible()
  })

  test('shows messages sidebar group with All Messages link and conversation link', async ({
    page,
  }) => {
    await loginAsUser(page, user1Id)
    await navigateTo(page, '/messages')

    await expect(page.getByTestId('messages-sidebar-group')).toBeVisible()
    await expect(page.getByTestId('messages-all-link')).toBeVisible()
    await expect(page.getByTestId('messages-conversation-link').first()).toBeVisible()
  })

  test('unauthenticated user is redirected to login', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/messages')
    await expect(page).toHaveURL('/login?next=%2Fmessages')
  })
})

test.describe('Direct Messages thread', () => {
  test('shows thread, compose input, and send button', async ({ page }) => {
    await loginAsUser(page, user1Id)
    await navigateTo(page, `/messages/${conversationId}`)

    await expect(page.getByTestId('dm-thread-messages')).toBeVisible()
    await expect(page.getByTestId('dm-compose-input')).toBeVisible()
    await expect(page.getByTestId('dm-send-button')).toBeVisible()
  })

  test('shows load-more button when thread has more than one page of messages', async ({
    page,
  }) => {
    await loginAsUser(page, user1Id)
    await navigateTo(page, `/messages/${paginatedConversationId}`)

    const messages = page.getByTestId('dm-thread-messages')
    const loadMore = messages.getByTestId('paginated-list-footer-load-more')
    await expect(loadMore).toBeVisible()
    await loadMore.press('Enter')
    await expect(loadMore).toBeHidden()
    // The keyboard focus stays where the button was.
    await expect(messages.getByText('No older messages')).toBeFocused()
  })
})

test.describe('Direct Messages resend', () => {
  test.use({
    allowErrorToasts: 'Asserts recovery after the reply to a send is lost',
    expectedServerErrors: [
      {
        pattern: /\/api\/v1\/my\/messages\/[^/]+\/messages/,
        reason: 'Mocked 504 in place of the first reply',
      },
    ],
  })

  test('sending again after a lost reply posts the message once', async ({ page }) => {
    const text = `See you at 6 ${randomSuffix()}`
    const endpoint = `**/api/v1/my/messages/${conversationId}/messages`
    // The server stores the message, but the browser gets a gateway timeout instead of its reply.
    let lostStatus = 0
    await page.route(
      endpoint,
      async route => {
        const request = route.request()
        // The browser adds these after interception, and the edge needs them to accept a web send.
        const stored = await route.fetch({
          headers: {
            ...request.headers(),
            origin: new URL(request.url()).origin,
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'sec-fetch-site': 'same-origin',
          },
        })
        lostStatus = stored.status()
        await route.fulfill({ status: 504, json: { code: 'GATEWAY_TIMEOUT' } })
      },
      { times: 1 },
    )
    await loginAsUser(page, user1Id)
    await navigateTo(page, `/messages/${conversationId}`)

    const input = page.getByTestId('dm-compose-input')
    const sendButton = page.getByTestId('dm-send-button')
    await input.fill(text)
    await sendButton.click()
    await expect(page.getByText('Failed to send message')).toBeVisible()
    expect(lostStatus).toBe(201)
    await expect(input).toHaveValue(text)

    const resent = page.waitForResponse(
      response => response.request().method() === 'POST' && response.url().includes(conversationId),
    )
    await sendButton.click()
    expect((await resent).status()).toBe(201)
    // Send empties the box at once, but the page asks before a reload until it has the reply.
    await expect(input).toBeEditable()
    await expect(input).toHaveValue('')

    await reloadPage(page)
    await expect(page.getByTestId('dm-thread-messages').getByText(text)).toHaveCount(1)
  })
})

test.describe('Direct Messages inbox pagination', () => {
  let paginatedInboxUserId = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    const inboxUser = await createTestUser({ username: `dm-inbox-pager-${suffix}` })
    if (!inboxUser) throw new Error('Failed to create inbox pagination user')
    paginatedInboxUserId = inboxUser.id

    const partnerUsers = await Promise.all(
      Array.from({ length: 51 }, (_, i) => createTestUser({ username: `dm-ptnr-${i}-${suffix}` })),
    )

    await Promise.all(
      partnerUsers.map(partner => {
        if (!partner) throw new Error('Failed to create partner user')
        return createTestDirectConversation({
          user1Id: paginatedInboxUserId,
          user2Id: partner.id,
        })
      }),
    )
  })

  test('shows load-more button when inbox has more than one page of conversations', async ({
    page,
  }) => {
    await loginAsUser(page, paginatedInboxUserId)
    await navigateTo(page, '/messages')

    const inbox = page.getByTestId('messages-inbox')
    const continuation = inbox.getByTestId('paginated-list-continuation')
    const loadMore = continuation.getByRole('button', { name: 'Load more' })
    await expect(loadMore).toBeVisible()
    const items = inbox.getByTestId('messages-inbox-item')
    await items.last().hover()
    // Clicking the button would race the load that starts when it scrolls into view. Going up and
    // down again scrolls on every try, in case the page was not listening yet the first time.
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, -100)
        await page.mouse.wheel(0, 2000)
        return items.count()
      })
      .toBe(51)
    await expect(continuation).toBeHidden()
  })

  test('shows sidebar load-more button when user has more than one page of conversations', async ({
    page,
  }) => {
    await loginAsUser(page, paginatedInboxUserId)
    await navigateTo(page, '/messages')

    const sidebar = page.getByTestId('sidebar-peer')
    const continuation = sidebar.getByTestId('paginated-list-continuation')
    await expect(continuation.getByRole('button', { name: 'Load more' })).toBeVisible()
  })
})

test.describe('Direct Messages privacy setting', () => {
  test.use({ storageState: AUTH_STATE })

  test('privacy page shows direct-messages-audience select', async ({ page }) => {
    await navigateTo(page, '/my/privacy')

    await expect(page.getByTestId('direct-messages-audience-select')).toBeVisible()
  })

  test('can update direct-messages-audience preference', async ({ page }) => {
    await navigateTo(page, '/my/privacy')

    await page.getByTestId('direct-messages-audience-select').click()
    await page.getByTestId('direct-messages-audience-option-nobody').click()
    await expect(page.getByTestId('direct-messages-audience-select')).toContainText('Nobody')

    // Reset back to everyone so the AUTH_STATE session is clean for other tests
    await page.getByTestId('direct-messages-audience-select').click()
    await page.getByTestId('direct-messages-audience-option-everyone').click()
    await expect(page.getByTestId('direct-messages-audience-select')).toContainText('Everyone')
  })
})
