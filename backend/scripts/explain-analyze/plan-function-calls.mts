import { type ExplainResult, hasLaunchedParallelWorkers } from '@vouchington/explain-plan'
import { getScenarioContract, type PlanExpectation } from './plan-expectations.mts'

type FunctionCallExpectation = Extract<PlanExpectation, { kind: 'maxFunctionCalls' }>

export function assertFunctionCallCap(
  result: ExplainResult,
  expectation: FunctionCallExpectation,
): void {
  if (expectation.captureIndex !== undefined && result.capture_index !== expectation.captureIndex)
    return
  if (expectation.max === 0 && result.function_calls === undefined)
    throw new Error(`${result.name} must capture function calls to forbid ${expectation.function}`)
  if (!result.function_calls_serial && hasLaunchedParallelWorkers(result.plan))
    throw new Error(
      `${result.name} launched parallel workers; transaction-local function counts omit worker calls`,
    )
  const calls = (result.function_calls ?? [])
    .filter(entry => entry.funcname === expectation.function)
    .reduce((total, entry) => total + entry.calls, 0)
  if (calls > expectation.max)
    throw new Error(
      `${result.name} called ${expectation.function} ${calls} times; expected at most ${expectation.max}`,
    )
}

/** Require call counts for a zero cap and an observed call for a positive cap. */
export function assertScenarioFunctionCalls(
  scenarioId: string,
  results: readonly ExplainResult[],
): void {
  const expectations = getScenarioContract(scenarioId).expectations
  for (const expectation of expectations) {
    if (expectation.kind !== 'maxFunctionCalls') continue
    if (
      !results.some(
        result =>
          result.scenario_id === scenarioId &&
          (expectation.captureIndex === undefined ||
            result.capture_index === expectation.captureIndex) &&
          (expectation.max === 0
            ? result.function_calls !== undefined
            : result.function_calls?.some(entry => entry.funcname === expectation.function)),
      )
    ) {
      if (expectation.max === 0)
        throw new Error(`${scenarioId} did not capture call counts for ${expectation.function}`)
      throw new Error(`${scenarioId} never called capped function ${expectation.function}`)
    }
  }
}
