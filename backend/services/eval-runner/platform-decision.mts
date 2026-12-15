import { assertGeminiEnabled } from '@services/ai-usage/gemini-rollout'
import { getEvalConfig } from '@services/evals/config'
import type { Run } from '@services/evals/run-types'
import type { StructuredDecisionRequest } from '@vouchington/ai/structured-decisions'
import { runEvalDecision } from './decisions.mts'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'

export type PlatformDecisionDependencies = {
  decisionFetch?: StructuredDecisionFetch
  decide?: typeof runEvalDecision
}

export async function runPlatformDecision(
  arm: Pick<Run['arms'][number], 'provider' | 'model'>,
  request: StructuredDecisionRequest,
  pilot: boolean,
  deps: PlatformDecisionDependencies,
) {
  const decide = deps.decide ?? runEvalDecision
  if (arm.provider === 'gemini') {
    await assertGeminiEnabled()
    if (pilot)
      return decide(arm.model, request, {
        timeoutMs: getEvalConfig().pilotTimeoutSeconds * 1000,
        fetch: deps.decisionFetch,
      })
  }
  return decide(arm.model, request)
}
