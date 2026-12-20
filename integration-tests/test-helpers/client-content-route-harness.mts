import { afterAll, beforeAll, vi } from 'vitest'
import http from 'node:http'

import serverApp from '../../backend/entrypoints/api/index.mts'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  createTestUserWithAge,
  insertTestStory,
  setTestItemStoryId,
  setUserVerificationFields,
} from '../../backend/test-helpers/index.mts'
import {
  createWebApiTestServer,
  buildWebApiTestProxyHeaders,
  createWebApiTestCookieHeader,
  createWebApiMfaTestCookieHeader,
} from '../web-api/routes.mts'
import {
  closeWebApiClientRuntime,
  createLoopbackClientFetch,
  withWebApiClientRuntime,
} from 'vouchington-tooling/integration-test-helpers'
import { listenOnFetchSafeLoopback } from '@vouchington/utils/fetch-ports'

const EIGHT_DAYS_MS = 8 * 24 * 60 * 60 * 1000

export type ClientContentRouteHarness = {
  userId: string
  userCookieHeader: Record<string, string>
  adminCookieHeader: Record<string, string>
  verifiedUserCookieHeader: Record<string, string>
  topicId: string
  rssFeedId: string
  rssFeedItemId: string
  rssFeedItemTitle: string
  storyId: string
  withClientRuntime: <T>(run: () => Promise<T>, cookieHeader?: Record<string, string>) => Promise<T>
}

type FixtureUser = Awaited<ReturnType<typeof createTestUser>>

export type ClientContentFixtureContext = {
  harness: ClientContentRouteHarness
  user: FixtureUser
  admin: FixtureUser
  verifiedUser: FixtureUser
}

type FixtureHook = (ctx: ClientContentFixtureContext) => Promise<void>

export type ClientContentRouteHarnessOptions = {
  rssFeedItemOptions?: () => { createdAt?: Date }
  afterPrimaryItem?: FixtureHook
  afterStoryLinked?: FixtureHook
}

export function installClientContentRouteHarness(
  options: ClientContentRouteHarnessOptions = {},
): ClientContentRouteHarness {
  let backendServer: http.Server
  let previousFetch: typeof globalThis.fetch
  let backendBaseUrl: string
  let clientRuntimeActive = false
  let clientCookieValue: string | undefined

  let userId: ClientContentRouteHarness['userId']
  let userCookieHeader: ClientContentRouteHarness['userCookieHeader']
  let adminCookieHeader: ClientContentRouteHarness['adminCookieHeader']
  let verifiedUserCookieHeader: ClientContentRouteHarness['verifiedUserCookieHeader']
  let topicId: ClientContentRouteHarness['topicId']
  let rssFeedId: ClientContentRouteHarness['rssFeedId']
  let rssFeedItemId: ClientContentRouteHarness['rssFeedItemId']
  let rssFeedItemTitle: ClientContentRouteHarness['rssFeedItemTitle']
  let storyId = ''

  const harness: ClientContentRouteHarness = {
    get userId() {
      return userId
    },
    get userCookieHeader() {
      return userCookieHeader
    },
    get adminCookieHeader() {
      return adminCookieHeader
    },
    get verifiedUserCookieHeader() {
      return verifiedUserCookieHeader
    },
    get topicId() {
      return topicId
    },
    get rssFeedId() {
      return rssFeedId
    },
    get rssFeedItemId() {
      return rssFeedItemId
    },
    get rssFeedItemTitle() {
      return rssFeedItemTitle
    },
    get storyId() {
      return storyId
    },
    withClientRuntime,
  }

  beforeAll(async () => {
    backendServer = createWebApiTestServer(serverApp.callback())
    backendBaseUrl = await listenOnFetchSafeLoopback(backendServer)
    vi.stubEnv('API_BASE_URL', backendBaseUrl)
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', backendBaseUrl)
    vi.stubEnv('PLAYWRIGHT_TEST', 'true')

    previousFetch = globalThis.fetch
    globalThis.fetch = createLoopbackClientFetch({
      baseUrl: backendBaseUrl,
      previousFetch,
      isActive: () => clientRuntimeActive,
      getCookie: () => clientCookieValue,
      buildHeaders: buildWebApiTestProxyHeaders,
      extraHeader: {
        name: 'X-CF-Worker-Secret',
        value: process.env.CF_WORKER_SECRET,
        mode: 'always',
      },
    })

    const user = await createTestUserWithAge(EIGHT_DAYS_MS)
    const admin = await createTestUser({ administrator: true })
    const verifiedUser = await createTestUser()
    await setUserVerificationFields(verifiedUser.id, { verificationStatus: 'verified' })
    userId = user.id
    userCookieHeader = await createWebApiTestCookieHeader(user.id)
    adminCookieHeader = await createWebApiMfaTestCookieHeader(admin.id)
    verifiedUserCookieHeader = await createWebApiTestCookieHeader(verifiedUser.id)

    const topic = await createTestTopic({ user: admin })
    topicId = topic.id
    rssFeedId = await createTestRssFeedWithTiming(topicId)
    const item = await createTestRssFeedItemWithUrl(rssFeedId, options.rssFeedItemOptions?.())
    rssFeedItemId = item.id
    rssFeedItemTitle = item.title
    const ctx: ClientContentFixtureContext = { harness, user, admin, verifiedUser }
    await options.afterPrimaryItem?.(ctx)

    const story = await insertTestStory({ title: 'Test Story for API' })
    storyId = story.id
    await setTestItemStoryId(rssFeedItemId, storyId)
    await options.afterStoryLinked?.(ctx)
  })

  afterAll(() =>
    closeWebApiClientRuntime({
      backendServer,
      previousFetch,
    }),
  )

  function withClientRuntime<T>(
    run: () => Promise<T>,
    cookieHeader?: Record<string, string>,
  ): Promise<T> {
    return withWebApiClientRuntime({
      cookieHeader,
      setActive: (active, cookie) => {
        clientRuntimeActive = active
        clientCookieValue = cookie
      },
      run,
    })
  }

  return harness
}
