import type { NativeConsumerManifestEntry } from './types.mts'

export const MEMBER_APPEALS_CLAIMS = [
  { key: 'native.swift.moderationAppeals.memberCancel', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberDetails', consumers: ['swift'] },
  { key: 'native.swift.moderationAppeals.memberDetailsRequired', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberDetailsTooLong', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberEligibleNotices', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberFileAppeal', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberGenericError', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberLoading', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberNoAppeals', consumers: ['swift'] },
  { key: 'native.swift.moderationAppeals.memberNoAppealsMessage', consumers: ['swift'] },
  { key: 'native.swift.moderationAppeals.memberNoEligibleNotices', consumers: ['swift'] },
  {
    key: 'native.swift.moderationAppeals.memberNoEligibleNoticesMessage',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.moderationAppeals.memberPendingExists', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberReason', consumers: ['swift'] },
  {
    key: 'native.swift.moderationAppeals.memberReasonContextMissing',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.moderationAppeals.memberReasonDisproportionate',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'native.swift.moderationAppeals.memberReasonIncorrectFacts',
    consumers: ['dotnet', 'swift'],
  },
  { key: 'native.swift.moderationAppeals.memberReasonOther', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberReasonRequired', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberReasonWrongRule', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberSelectReason', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberSignInMessage', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberSubmit', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberSubmitted', consumers: ['dotnet', 'swift'] },
  { key: 'native.swift.moderationAppeals.memberVerified', consumers: ['swift'] },
  { key: 'native.swift.moderationAppeals.memberVerify', consumers: ['swift'] },
  { key: 'native.swift.moderationAppeals.memberYourAppeals', consumers: ['dotnet', 'swift'] },
] as const satisfies readonly NativeConsumerManifestEntry[]
