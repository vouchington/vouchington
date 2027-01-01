import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertEntityRelation,
  insertTestUrl,
  insertTestUrlHostname,
} from '../../backend/test-helpers/index.mts'

export async function insertVouchedLink() {
  const host = `pw-vouched-${randomSuffix()}.example.com`
  const hostnameId = await insertTestUrlHostname({ hostname: host, is_crawlable: true })
  const urlId = await insertTestUrl({ url: `https://${host}/page`, hostnameId })
  const voucher = await createTestUser({ username: `pw-voucher-${randomSuffix()}` })
  if (!voucher) throw new Error('Failed to create the vouching user')
  await insertEntityRelation('relation__user__vouch__url', voucher.id, urlId)
  return { host, voucher, urlId }
}
