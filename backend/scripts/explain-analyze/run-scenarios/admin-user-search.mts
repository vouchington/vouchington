import { encodeCursor } from '@modules/pagination'
import { usersSearchCursorScope } from '@services/users/search'
import { searchAdminUsers, searchDiscoverableUsers, searchUsers } from '../run-services.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { ADMIN_EMAIL_PROBE, ADMIN_EMAIL_PROBE_INDEX } from '../seed-data/admin-emails.mts'
import { seedUuid } from '../seed-data/common.mts'
import { type PlanExpectation, registerScenarioContract } from '../plan-expectations.mts'

const usernameWalkExpectations: readonly PlanExpectation[] = [
  { kind: 'usesIndexes', indexes: ['idx_users__public_username'], noSort: true },
  { kind: 'custom', name: 'usernamePrefixWalk' },
]

export async function runAdminUserSearchScenarios(): Promise<void> {
  registerScenarioContract('search-users', {
    expectations: usernameWalkExpectations,
  })
  await runAndCapture('search-users', async () => {
    const page = await searchUsers('seeduser', { limit: 25 })
    if (page.results.length !== 25 || !page.page_info.end_cursor)
      throw new Error('Public user search must fill the page and return a continuation cursor')
    if (page.results.some(user => user.id === seedUuid(20_000, '01')))
      throw new Error('Public user search returned the deleted seed user')
  })
  registerScenarioContract('search-users-after', {
    expectations: usernameWalkExpectations,
  })
  await runAndCapture('search-users-after', async () => {
    const scope = usersSearchCursorScope({ query: 'seeduser', admin: false })
    const after = encodeCursor({ name: 'seeduser8999', id: seedUuid(8_999, '01'), scope })
    const page = await searchUsers('seeduser', { limit: 25, after })
    if (page.results.length !== 25 || page.results[0]?.username !== 'seeduser9')
      throw new Error('Public user search must fill the page directly after the username cursor')
  })
  registerScenarioContract('search-users-selective', {
    expectations: usernameWalkExpectations,
  })
  await runAndCapture('search-users-selective', async () => {
    const page = await searchUsers('seeduser9999', { limit: 25 })
    if (page.results.length !== 1 || page.results[0]?.username !== 'seeduser9999')
      throw new Error('Selective public username prefix must return its one seeded match')
  })
  registerScenarioContract('search-users-discoverable', {
    expectations: usernameWalkExpectations,
  })
  await runAndCapture('search-users-discoverable', async () => {
    const people = await searchDiscoverableUsers('seeduser', {
      limit: 25,
      viewerId: seedUser.id,
    })
    if (people.length !== 25) throw new Error('Username search for the top bar must fill the page')
  })
  registerScenarioContract('search-users-missing', {
    expectations: usernameWalkExpectations,
    allowEmptyResult: true,
  })
  await runAndCapture('search-users-missing', async () => {
    const page = await searchUsers('aaaa', { limit: 25 })
    if (page.results.length !== 0)
      throw new Error('Missing public username prefix must skip nonmatching seed users')
  })
  await runAndCapture(
    'search-admin-users',
    () => searchAdminUsers('seeduser', { limit: 25 }),
    'prefix',
  )
  await runAndCapture(
    'search-admin-users-uuid',
    () => searchAdminUsers(seedUser.id, { limit: 25 }),
    'uuid',
  )
  registerScenarioContract('search-admin-users-email', {
    expectations: [{ kind: 'custom', name: 'adminEmail' }],
  })
  await runAndCapture(
    'search-admin-users-email',
    async () => {
      const { results } = await searchAdminUsers(ADMIN_EMAIL_PROBE, { limit: 25 })
      if (results.length !== 1 || results[0]?.id !== seedUuid(ADMIN_EMAIL_PROBE_INDEX, '01'))
        throw new Error('Admin email EXPLAIN probe must return its seeded user')
    },
    'email',
    'searchAdminUsers',
  )
}
