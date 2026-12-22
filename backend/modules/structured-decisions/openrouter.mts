export const GEMINI_DECISION_MODEL = 'gemini-decision-2'

export const openRouterDecisions = [
  { provider: 'openai', model: 'openai/gpt-6-luna-decisions' },
  { provider: 'gemini', model: `google/${GEMINI_DECISION_MODEL}` },
  { provider: 'typesafe', model: 'typesafe/jev-1.13' },
  { provider: 'typesafe', model: 'typesafe/jev-1.14' },
] as const

export function openRouterDecision(model: unknown) {
  return openRouterDecisions.find(entry => entry.model === model)
}
