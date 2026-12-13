import { createPlanCapture, writePlanCaptureFile } from '@vouchington/explain-plan'
import type { CapturedResult } from '../explain-coverage-files.mts'

export async function writeCoverageCapture(
  path: string,
  fixture: { results: CapturedResult[]; completedScenarioIds: string[] },
) {
  const pass = fixture.results.map(result => ({
    ...result,
    plan: {},
    execution_time_ms: 0,
    planning_time_ms: 0,
    timestamp: '2026-01-01T00:00:00Z',
  }))
  await writePlanCaptureFile(
    path,
    createPlanCapture({ passes: [pass, pass], completedScenarioIds: fixture.completedScenarioIds }),
  )
}
