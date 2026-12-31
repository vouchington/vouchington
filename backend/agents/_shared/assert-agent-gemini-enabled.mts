import { assertGeminiEnabled } from '@services/ai-usage/gemini-rollout'
import { isModelProviderError } from '@vouchington/ai/providers'
import type { recordModelProviderAlarm } from '@modules/on-error'
import { alarmProviderFailure } from './alarm-provider-failure.mts'

/** A disabled platform client fails before the agent reserves a paid turn. */
export async function assertAgentGeminiEnabled(
  service: string,
  record?: typeof recordModelProviderAlarm,
) {
  try {
    await assertGeminiEnabled()
  } catch (err) {
    if (isModelProviderError(err)) alarmProviderFailure(err, service, 'gemini', record)
    throw err
  }
}
