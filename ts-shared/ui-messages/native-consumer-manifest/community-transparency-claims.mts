import type { NativeConsumerManifestEntry } from './types.mts'

export const COMMUNITY_TRANSPARENCY_CLAIMS = [
  { key: 'native.swift.communityRows.transparencyBucketDetail', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.communityRows.transparencyCategories.accept',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.activateRestriction',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.agentModeration',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.approve',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.communityRows.transparencyCategories.ban', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.communityRows.transparencyCategories.changeRole',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.communityAi',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.communityRows.transparencyCategories.deny', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.communityRows.transparencyCategories.dismissAppeal',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.dismissReport',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.harassment',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.communityRows.transparencyCategories.hold', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.communityRows.transparencyCategories.illegalContent',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.liftBan',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.liftRestriction',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.communityRows.transparencyCategories.lock', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.communityRows.transparencyCategories.misinformation',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.openAiModeration',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.other',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.communityRows.transparencyCategories.pin', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.communityRows.transparencyCategories.postClearanceRejection',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.reduce',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.reject',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.remove',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.removeMember',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.resolveAppeal',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.resolveReport',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.communityRows.transparencyCategories.spam', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.communityRows.transparencyCategories.spamDetection',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.suspend',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.unlock',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.unpin',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.unsuspend',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.voteManipulation',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.communityRows.transparencyCategories.warn', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.communityRows.transparencyEmpty', consumers: ['dotnet', 'swift'] },
  {
    key: 'native.swift.communityRows.transparencyLatestReleasedDay',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.communityRows.transparencyLocked', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.communityRows.transparencyReleasedOn', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]
