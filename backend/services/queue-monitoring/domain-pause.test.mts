import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { readStaffActionHistory } from '@voucha/test-helpers/staff-action-history'
import { expectStaffOperationHistory } from '@voucha/test-helpers/staff-operation-history'
import { getQueueDomainControl, resumeQueueDomain } from '@services/queue-domain-controls'
import { setQueueDomainPaused } from './domain-pause.mts'

// The pause row is global across test processes, so each test pauses a domain no worker serves.
function testDomain(): string {
  const domain = `test-${randomUUID()}`
  onTestFinished(() => resumeQueueDomain(domain).then(() => undefined))
  return domain
}

describe('pausing a queue domain', () => {
  it('pauses with a reason, resumes, audits one operation per change, and ignores a repeat', async () => {
    const actor = await createTestUser({ administrator: true })
    const domain = testDomain()

    await expect(
      setQueueDomainPaused(actor.id, 'background', domain, {
        paused: true,
        reason: '  investigating upstream  ',
      }),
    ).resolves.toEqual({ success: true })
    await setQueueDomainPaused(actor.id, 'background', domain, { paused: true })
    await expect(getQueueDomainControl(domain)).resolves.toMatchObject({
      paused: true,
      pausedBy: actor.id,
      reason: 'investigating upstream',
    })

    await setQueueDomainPaused(actor.id, 'background', domain, { paused: false })
    await setQueueDomainPaused(actor.id, 'background', domain, { paused: false })
    await expect(getQueueDomainControl(domain)).resolves.toMatchObject({ paused: false })

    const history = await readStaffActionHistory(actor.id)
    for (const type of ['queue_pause', 'queue_resume']) {
      expect(
        history.filter(row => row.action_type === type && row.metadata.phase === 'requested'),
      ).toHaveLength(1)
      await expectStaffOperationHistory(actor.id, type)
    }
    expect(history.find(row => row.action_type === 'queue_pause')).toMatchObject({
      queue_name: 'background',
      reason: 'investigating upstream',
      metadata: { domain },
    })
  })

  it('rejects a reason longer than the stored limit without pausing', async () => {
    const actor = await createTestUser({ administrator: true })
    const domain = testDomain()

    await expect(
      setQueueDomainPaused(actor.id, 'background', domain, {
        paused: true,
        reason: 'x'.repeat(501),
      }),
    ).rejects.toMatchObject({ status: 422 })
    await expect(getQueueDomainControl(domain)).resolves.toMatchObject({ paused: false })
  })
})
