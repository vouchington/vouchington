import { randomUUID } from 'node:crypto'
import { describe, it, expect, onTestFinished } from 'vitest'
import { beginTransaction } from '@voucha/test-helpers'
import {
  createPromptRace,
  promptHistory,
  deactivatePrompt,
  promptReceipt,
  reseedPrompts,
} from '@voucha/test-helpers/data-stores/psql/agent-publication'
import { makeModelCallResult } from '@voucha/test-helpers/agents/model-call-result'
import { recordAiUsage } from '@services/ai-usage/record'
import { modelRoutingConfig } from '@services/ai-usage/model-routing-config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { promptOverrideFieldName } from '@modules/model-providers/routing'
import { getActiveAgentPrompt } from './agent-prompt.mts'
import { publishAgentPrompt } from './publish-agent-prompt.mts'

describe('agent prompt publication', () => {
  it('commits only one concurrent publication of the same revision', async () => {
    const slug = 'story-post'
    const before = await getActiveAgentPrompt(slug)
    const scope = await createPromptRace(before.promptVersionId)
    await using first = await beginTransaction()
    await using second = await beginTransaction()
    expect(first.client).not.toBe(second.client)
    await scope(first)
    await scope(second)

    async function publish(query: typeof first, prompt: string) {
      try {
        const result = await publishAgentPrompt(
          {
            slug,
            expectedId: before.promptVersionId,
            prompt,
            modelClass: 'openai/luna',
            modelVersion: '6',
          },
          query,
        )
        await query.commit()
        return { id: result.promptVersionId, prompt }
      } catch (err) {
        await query.rollback()
        throw err
      }
    }
    const results = await Promise.allSettled([publish(first, 'First'), publish(second, 'Second')])
    const winners = results.filter(result => result.status === 'fulfilled')
    expect(winners).toHaveLength(1)
    expect(results.filter(result => result.status === 'rejected')).toMatchObject([
      { reason: { status: 409 } },
    ])
    await using check = await beginTransaction()
    await scope(check)
    const history = await promptHistory(check, before.classifierId)
    expect(history).toHaveLength(2)
    expect(history.filter(row => row.active)).toMatchObject(winners.map(result => result.value))
  })

  it.each(['story-post', 'autotagger-agent'] as const)(
    'publishes %s inside a rollback-only transaction',
    async slug => {
      await modelRoutingConfig.waitForInitialization()
      const field = promptOverrideFieldName(slug)
      onTestFinished(overrideDynamicConfigFieldsForTest(modelRoutingConfig, { [field]: '' }))
      await using query = await beginTransaction()
      const before = await getActiveAgentPrompt(slug, query)
      const agentSlug = randomUUID()
      await recordAiUsage(
        {
          ...makeModelCallResult(null),
          agentSlug,
          promptVersionId: before.promptVersionId,
          resolvedModel: before.selection.model,
        },
        query,
      )
      const initial = await reseedPrompts(query, before.classifierId)
      const input = {
        slug,
        expectedId: before.promptVersionId,
        prompt: 'New instructions.\n',
        modelClass: 'openai/luna',
        modelVersion: slug === 'story-post' ? '6' : null,
      }
      await expect(publishAgentPrompt({ ...input, prompt: '  \n' }, query)).rejects.toThrow(
        'nonblank instructions',
      )
      await expect(publishAgentPrompt({ ...input, modelVersion: '99' }, query)).rejects.toThrow(
        RangeError,
      )
      expect(await getActiveAgentPrompt(slug, query)).toEqual(before)
      const published = await publishAgentPrompt(input, query)
      await expect(publishAgentPrompt(input, query)).rejects.toMatchObject({ status: 409 })
      const history = await reseedPrompts(query, before.classifierId)
      expect(history).toHaveLength(initial.length + 1)
      expect(history.filter(r => r.active)).toEqual([
        {
          id: published.promptVersionId,
          prompt: input.prompt,
          model_class: input.modelClass,
          model_version: input.modelVersion,
          active: true,
        },
      ])
      expect(await getActiveAgentPrompt(slug, query)).toMatchObject({
        promptVersionId: published.promptVersionId,
        prompt: input.prompt,
        selection: { provider: 'openai', model: 'gpt-6-luna' },
      })
      onTestFinished(
        overrideDynamicConfigFieldsForTest(modelRoutingConfig, { [field]: 'claude/haiku' }),
      )
      expect((await getActiveAgentPrompt(slug, query)).selection.model).toBe('claude-haiku-5-5')
      expect(await promptReceipt(query, agentSlug, before.promptVersionId)).toEqual({
        prompt_version_id: before.promptVersionId,
        resolved_model: before.selection.model,
      })
      await deactivatePrompt(query, published.promptVersionId)
      const inactive = await reseedPrompts(query, before.classifierId)
      expect(inactive).toHaveLength(history.length)
      expect(inactive.filter(r => r.active)).toEqual([])
      await expect(
        publishAgentPrompt({ ...input, expectedId: published.promptVersionId }, query),
      ).rejects.toMatchObject({ status: 409 })
    },
  )
})
