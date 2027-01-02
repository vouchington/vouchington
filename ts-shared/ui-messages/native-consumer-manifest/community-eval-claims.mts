import type { NativeConsumerManifestEntry } from './types.mts'

export const COMMUNITY_EVAL_CLAIMS = [
  { key: 'evals.cases', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'evals.casesRuleActionChanged', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'evals.noCasesYet', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'evals.notRunning', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'evals.notRunningRuleActionChanged', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'evals.notRunningSourceDeleted', consumers: ['dotnet', 'swift'], pending: true },
  { key: 'evals.olderCases', consumers: ['dotnet', 'swift'], pending: true },
  {
    key: 'extracted.communities.personalEvals.cancelled',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.completed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.create',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.created',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.disclosure',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.empty',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.failed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.history',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.key',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.matches',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.newest',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.older',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.provider',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.queued',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.refreshFailed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.remove',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.removed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.retryKeys',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.rule',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.run',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.runFailed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.runId',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.running',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.sample',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.save',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.saved',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.title',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.totals',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.unnamed',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.personalEvals.warning',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  { key: 'native.personalEvals.keyRejected', consumers: ['dotnet', 'swift'], pending: true },
] as const satisfies readonly NativeConsumerManifestEntry[]
