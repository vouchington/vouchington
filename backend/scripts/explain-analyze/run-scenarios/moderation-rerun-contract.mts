import type { BoundedIndexRead } from '../plan-index-reads.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { RERUN_OUTCOME_SEEDED_RUN_COUNT } from '../seed-data/moderation-rerun-outcomes.mts'
import { MODERATION_RERUN_SCENARIO_IDS } from '../moderation-rerun-scenario-ids.mts'

type ScenarioId = (typeof MODERATION_RERUN_SCENARIO_IDS)[number]

const reportLookup = {
  kind: 'boundedIndexRead',
  relation: 'moderation_report_judgement_runs',
  index: 'moderation_report_judgement_runs_pkey',
  keys: ['id'],
} as const

// The composite unique key also pins `id`, so the planner may pick it over the pkey on a tie.
const compositeIndex = 'moderation_report_judgement_runs_moderation_report_id_id_key'
const reportStatusRead = { ...reportLookup, alternateIndex: compositeIndex } as const

const activeIndex = 'idx_moderation_report_judgement_runs__active_id'

export const reportRetention = { ...reportLookup, cutoffPage: 'delete' } as const
export const reportExpiry = {
  ...reportLookup,
  index: activeIndex,
  cutoffPage: 'exclusive',
} as const

function reportUpdate(name: string): BoundedIndexRead {
  return {
    ...reportLookup,
    alternateIndex: activeIndex,
    keyedWrite: { name, operation: 'Update' },
  }
}

const failure = reportUpdate('markReportJudgementRunsFailed')
const reportChecks: Partial<Record<ScenarioId, BoundedIndexRead>> = {
  'report-rerun-admission': {
    ...reportLookup,
    keyedWrite: { name: 'createReportJudgementRun', operation: 'Insert', plainInsert: true },
  },
  'report-rerun-status': reportStatusRead,
  'report-rerun-result': reportStatusRead,
  'report-rerun-success-complete': {
    ...reportUpdate('insertReportJudgement:completeRun'),
    indexLeaves: [compositeIndex],
  },
  'report-rerun-expired': reportUpdate('markReportJudgementRunExpired'),
  'report-rerun-failed': failure,
  'report-rerun-failed-batch-10': failure,
  'report-rerun-failed-batch-30': failure,
}

export function registerModerationRerunScenario(id: ScenarioId, maxProcessedRows = 3): void {
  const reportCheck = reportChecks[id]
  registerScenarioContract(id, {
    seededRows: {
      moderation_report_judgement_runs: RERUN_OUTCOME_SEEDED_RUN_COUNT,
      moderation_appeal_resolution_runs: RERUN_OUTCOME_SEEDED_RUN_COUNT,
    },
    expectations: [
      ...(reportCheck ? [reportCheck] : []),
      {
        kind: 'maxProcessedRows',
        relation: 'moderation_report_judgement_runs',
        max: maxProcessedRows,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'moderation_appeal_resolution_runs',
        max: maxProcessedRows,
      },
      { kind: 'maxProcessedRows', relation: 'moderation_report_judgements', max: maxProcessedRows },
      { kind: 'maxProcessedRows', relation: 'moderation_appeals', max: maxProcessedRows },
    ],
    forbidSequentialScans: [
      'moderation_report_judgement_runs',
      'moderation_appeal_resolution_runs',
    ],
  })
}
