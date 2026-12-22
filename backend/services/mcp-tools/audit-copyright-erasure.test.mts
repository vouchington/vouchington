import { runCopyrightAdmissionWinsDestructionRace } from '@voucha/test-helpers/copyright-admission-destruction-race'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { createRetentionEmailCase } from '@voucha/test-helpers/services/copyright-notices/retention-email-case'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  publishCopyrightCasePurgeCoverage,
  settleCopyrightCasePurgeFixtureActions,
  useCopyrightCasePurgePageSize,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { purgeCopyrightCase } from '@services/copyright-notices/retention-case-purge-page'
import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { issueTestOAuthTokensForClient } from '@voucha/test-helpers/services/oauth-authorization-server/test-support'
import {
  readTestCopyrightDecisionRationales,
  runCopyrightMcpAuditDuringPurgeLock,
} from '@voucha/test-helpers/copyright-mcp-audit'
import { readTestMcpCallAuditEvents } from '@voucha/test-helpers/entities/mcp-call-audit'
import { createMcpCallAuditContext, recordMcpCallAudit } from './audit.mts'
import { ADMIN_MCP_SERVER_CONFIG } from './config.mts'

function assertAuditOutcome(outcomes: readonly string[], conflict: unknown) {
  const serializationConflict = expect.objectContaining({
    status: 409,
    cause: expect.objectContaining({ code: '40001' }),
  })
  expect({ outcomes, conflict }).toEqual(
    outcomes.length === 0
      ? { outcomes: [], conflict: serializationConflict }
      : { outcomes: ['accepted'], conflict: undefined },
  )
}

describe('MCP copyright audit after evidence erasure', () => {
  useAutomaticProvisionalWithholding()
  const bucket = useCopyrightEvidenceBucket()
  const setPageSize = useCopyrightCasePurgePageSize()

  // no-mistakes-timeout-reason: real email admission, versioned evidence deletion, and MCP audit
  it('retains an admitted rationale through purge admission and removes it with the owned case', async () => {
    await setPageSize(100)
    const user = await createTestUser({ administrator: true })
    const { clientId } = await issueTestOAuthTokensForClient(user, {
      audience: 'admin',
      scope: 'mcp.admin:read',
    })
    const fixture = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(fixture.noticeId)
    await publishCopyrightCasePurgeCoverage(fixture.noticeId)
    for (const key of fixture.evidenceKeys) await bucket.put(key, { versions: 2 })
    const context = createMcpCallAuditContext(ADMIN_MCP_SERVER_CONFIG, user.id, {
      credential: 'oauth',
      oauthClientId: clientId,
    })
    const { destroyed } = await runCopyrightAdmissionWinsDestructionRace({
      admissionMarker: '/* recordMcpCallAudit:legalRationales */',
      admissionBinding: fixture.noticeId,
      destructionMarker: 'readCopyrightCasePurgeParties',
      admit: () =>
        recordMcpCallAudit(context, [
          {
            jsonrpcMethod: 'tools/call',
            toolName: 'replay_copyright_intent',
            outcome: 'accepted',
            copyrightRationale: 'Admitted before purge acquired its case',
            copyrightTarget: { kind: 'notice', id: fixture.noticeId },
          },
        ]),
      destroy: () => purgeCopyrightCase(fixture.noticeId, new Date('2100-01-01T12:00:00.000Z')),
    })
    expect(destroyed).toBe(true)
    expect(await readTestCopyrightDecisionRationales(user.id)).toEqual([])
    expect((await readTestMcpCallAuditEvents(user.id)).map(event => event.outcome)).toEqual([
      'accepted',
    ])
    expect(await Promise.all(fixture.evidenceKeys.map(bucket.countVersions))).toEqual(
      fixture.evidenceKeys.map(() => 0),
    )
  }, 30_000)

  // no-mistakes-timeout-reason: real email admission, versioned evidence deletion, and MCP audit
  it('cannot admit rationale from a snapshot taken before the real purge erases evidence', async () => {
    await setPageSize(100)
    const user = await createTestUser({ administrator: true })
    const { clientId } = await issueTestOAuthTokensForClient(user, {
      audience: 'admin',
      scope: 'mcp.admin:read',
    })
    const fixture = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(fixture.noticeId)
    await publishCopyrightCasePurgeCoverage(fixture.noticeId)
    for (const key of fixture.evidenceKeys) await bucket.put(key, { versions: 2 })
    const context = createMcpCallAuditContext(ADMIN_MCP_SERVER_CONFIG, user.id, {
      credential: 'oauth',
      oauthClientId: clientId,
    })
    const restore = afterPostgresTransactionQueryForTest(
      '/* recordMcpCallAudit */',
      values => values.includes(context.correlationId),
      async () => {
        await expect(
          purgeCopyrightCase(fixture.noticeId, new Date('2100-01-01T12:00:00.000Z')),
        ).resolves.toBe(true)
      },
    )
    let conflict: unknown
    try {
      await recordMcpCallAudit(context, [
        {
          jsonrpcMethod: 'tools/call',
          toolName: 'replay_copyright_intent',
          outcome: 'accepted',
          copyrightRationale: 'Attempt racing real case erasure',
          copyrightTarget: { kind: 'notice', id: fixture.noticeId },
        },
      ])
    } catch (err) {
      conflict = err
    } finally {
      restore()
    }
    expect(await Promise.all(fixture.evidenceKeys.map(bucket.countVersions))).toEqual(
      fixture.evidenceKeys.map(() => 0),
    )
    expect(await readTestCopyrightDecisionRationales(user.id)).toEqual([])
    const outcomes = (await readTestMcpCallAuditEvents(user.id)).map(event => event.outcome)
    assertAuditOutcome(outcomes, conflict)
  }, 30_000)

  it('keeps only the security attempt when rationale admission starts after case purge', async () => {
    await setPageSize(100)
    const user = await createTestUser({ administrator: true })
    const { clientId } = await issueTestOAuthTokensForClient(user, {
      audience: 'admin',
      scope: 'mcp.admin:read',
    })
    const fixture = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(fixture.noticeId)
    await publishCopyrightCasePurgeCoverage(fixture.noticeId)
    for (const key of fixture.evidenceKeys) await bucket.put(key, { versions: 2 })
    await expect(
      purgeCopyrightCase(fixture.noticeId, new Date('2100-01-01T12:00:00.000Z')),
    ).resolves.toBe(true)
    const context = createMcpCallAuditContext(ADMIN_MCP_SERVER_CONFIG, user.id, {
      credential: 'oauth',
      oauthClientId: clientId,
    })
    await recordMcpCallAudit(context, [
      {
        jsonrpcMethod: 'tools/call',
        toolName: 'replay_copyright_intent',
        outcome: 'accepted',
        copyrightRationale: 'Attempted rationale after erasure',
        copyrightTarget: { kind: 'notice', id: fixture.noticeId },
      },
    ])
    expect((await readTestMcpCallAuditEvents(user.id)).map(event => event.outcome)).toEqual([
      'accepted',
    ])
    expect(await readTestCopyrightDecisionRationales(user.id)).toEqual([])
  })

  // no-mistakes-timeout-reason: real email admission, versioned evidence deletion, and serialized purge lock race
  it('rejects or omits rationale after concurrent case purge', async () => {
    await setPageSize(100)
    const user = await createTestUser({ administrator: true })
    const { clientId } = await issueTestOAuthTokensForClient(user, {
      audience: 'admin',
      scope: 'mcp.admin:read',
    })
    const fixture = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(fixture.noticeId)
    await publishCopyrightCasePurgeCoverage(fixture.noticeId)
    for (const key of fixture.evidenceKeys) await bucket.put(key, { versions: 2 })
    const context = createMcpCallAuditContext(ADMIN_MCP_SERVER_CONFIG, user.id, {
      credential: 'oauth',
      oauthClientId: clientId,
    })
    const { purged, conflict } = await runCopyrightMcpAuditDuringPurgeLock({
      noticeId: fixture.noticeId,
      purge: () => purgeCopyrightCase(fixture.noticeId, new Date('2100-01-01T12:00:00.000Z')),
      audit: () =>
        recordMcpCallAudit(context, [
          {
            jsonrpcMethod: 'tools/call',
            toolName: 'replay_copyright_intent',
            outcome: 'accepted',
            copyrightRationale: 'Case reviewed before purge committed',
            copyrightTarget: { kind: 'notice', id: fixture.noticeId },
          },
        ]),
    })
    expect(purged).toBe(true)
    const outcomes = (await readTestMcpCallAuditEvents(user.id)).map(event => event.outcome)
    assertAuditOutcome(outcomes, conflict)
    expect(await readTestCopyrightDecisionRationales(user.id)).toHaveLength(0)
  }, 30_000)
})
