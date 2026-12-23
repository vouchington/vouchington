import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { validateResponseContract } from './contract-schema.mts'
import type { ApiFixtureManifest } from './types.mts'

const fixtureRoot = new URL('../../../api-fixtures/v1/', import.meta.url)
const manifest = JSON.parse(
  readFileSync(new URL('manifest.json', fixtureRoot), 'utf8'),
) as ApiFixtureManifest
const queueContract =
  manifest.backendResponseContracts['GET:/api/v1/communities/:communitySlug/moderation-queue']!
function response(id: string): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL(`responses/${id}.json`, fixtureRoot), 'utf8')) as Record<
    string,
    unknown
  >
}

describe('native community moderation queue response contracts', () => {
  it('preserves required report fields and reason while held review fields remain nullable', () => {
    const report = response('web.communities.moderation-queue.default')
    const held = response('native.communities.moderation-queue.held.default')
    expect(validateResponseContract(queueContract.schema, report)).toEqual([])
    expect(validateResponseContract(queueContract.schema, held)).toEqual([])
    expect((held.entries as Record<string, unknown>[])[0]).toMatchObject({
      queue_source: 'community_review',
      reason: null,
      automod_hold: { rule_text: 'No referral links' },
    })

    const invalidReport = structuredClone(report)
    const entry = (invalidReport.entries as Record<string, unknown>[])[0]!
    delete entry.report_count
    entry.reason = null
    expect(validateResponseContract(queueContract.schema, invalidReport)).not.toEqual([])
  })
})
