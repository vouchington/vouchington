import type { ExplainResult } from '@vouchington/explain-plan'

export const results: ExplainResult[] = []
export const repeatedResults: ExplainResult[] = []
export const completedScenarioIds: string[] = []

export type IsolatedCaptures = {
  results: readonly ExplainResult[]
  repeatedResults: readonly ExplainResult[]
  completedScenarioIds: readonly string[]
}

export function addIsolatedCaptures(captures: IsolatedCaptures): void {
  for (const result of captures.results) results.push(result)
  for (const result of captures.repeatedResults) repeatedResults.push(result)
  for (const id of captures.completedScenarioIds) completedScenarioIds.push(id)
}
