import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it } from 'vitest'
import { autotaggerPaidLimitsConfig } from '../limits-config.mts'
import { resolveAutotaggerAgentRunConfiguration } from './configuration.mts'

describe('resolveAutotaggerAgentRunConfiguration (real PG)', () => {
  it('pins the active prompt and concrete model in the replay identity', async () => {
    const resolved = await resolveAutotaggerAgentRunConfiguration()

    expect(resolved).toMatchObject({
      remote: null,
      agent: {
        candidateKind: 'topic',
        promptVersionId: expect.any(String),
        prompt: expect.stringContaining('submit_topics'),
        resolvedModel: 'claude-haiku-5-5',
      },
      configuration: {
        revision: 1,
        actorId: resolved?.actorId,
        classifierId: expect.any(String),
        promptVersionId: resolved?.agent?.promptVersionId,
        selection: { provider: 'anthropic', model: 'claude-haiku-5-5' },
      },
    })
    expect(JSON.parse(resolved!.configurationJson)).toEqual(resolved!.configuration)
  })

  it('is no work while the operator kill switch is off', async () => {
    await autotaggerPaidLimitsConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(autotaggerPaidLimitsConfig, {
      enabled: false,
    })
    try {
      await expect(resolveAutotaggerAgentRunConfiguration()).resolves.toBeNull()
    } finally {
      restore()
    }
  })
})
