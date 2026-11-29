import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'

// Shared-buffer ceilings for searchPendingCopyrightEnforcementAssessmentIds.
// force_custom_plan replans fn_current_copyright_form_screening's 9-table SQL body per invocation
// (~247 catalog buffer hits/call), so its budget is higher than force_generic_plan's cached plan
// (~22 buffer hits/call). Both still catch calling the function on the before-since decoy cohort.
const BUFFER_LIMITS = {
  'copyright-pending-enforcement-first': {
    force_generic_plan: 16_000,
    force_custom_plan: 180_000,
    auto: 180_000,
  },
  'copyright-pending-enforcement-continuation': {
    force_generic_plan: 6_000,
    force_custom_plan: 35_000,
    auto: 35_000,
  },
} as const

export function assertCopyrightPendingEnforcementBuffers(result: ExplainResult): void {
  const [root] = collectPlanNodes(result.plan)
  const hits = root?.['Shared Hit Blocks']
  const reads = root?.['Shared Read Blocks']
  if (typeof hits !== 'number' || typeof reads !== 'number') {
    throw new Error(`${result.name} must report shared buffers`)
  }
  const scenarioId = result.scenario_id
  if (
    scenarioId !== 'copyright-pending-enforcement-first' &&
    scenarioId !== 'copyright-pending-enforcement-continuation'
  ) {
    throw new Error(`Unexpected scenario for copyrightPendingEnforcementBuffers: ${scenarioId}`)
  }
  const mode = result.plan_cache_mode ?? 'auto'
  const limit = BUFFER_LIMITS[scenarioId][mode]
  const total = hits + reads
  if (total > limit) {
    throw new Error(
      `${result.name} accessed ${total} shared buffers (${hits} hit + ${reads} read); expected at most ${limit}`,
    )
  }
}
