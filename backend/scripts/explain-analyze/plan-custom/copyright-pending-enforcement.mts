import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'

// Order-of-magnitude shared-buffer ceilings (~2x pre-VACUUM measurements) for
// searchPendingCopyrightEnforcementAssessmentIds. The tight regression guards are
// maxProcessedRows and maxFunctionCalls; these buffer bounds stay loose enough to avoid
// CI drift while still catching a large I/O blowup.
// Measured pre-VACUUM (post-VACUUM):
// - first:        167,113 (113,586) force_custom_plan, 13,529 (13,331) force_generic_plan
// - continuation:  30,705  (21,515) force_custom_plan,  4,748  (4,648) force_generic_plan
// force_custom_plan replans fn_current_copyright_form_screening's 9-table SQL body per call
// (~247 catalog hits/call vs ~22 hits/call under force_generic_plan's cached plan).
const BUFFER_LIMITS = {
  'copyright-pending-enforcement-first': {
    force_generic_plan: 30_000,
    force_custom_plan: 350_000,
    auto: 350_000,
  },
  'copyright-pending-enforcement-continuation': {
    force_generic_plan: 10_000,
    force_custom_plan: 65_000,
    auto: 65_000,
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
