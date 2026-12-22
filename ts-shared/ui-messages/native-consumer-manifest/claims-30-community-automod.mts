import type { NativeConsumerManifestEntry } from './types.mts'

/** Rule action copy awaits adoption on both native moderator surfaces. */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_30_COMMUNITY_AUTOMOD = [
  {
    key: 'extracted.communities.communityAutomodActionForm.automodActionSaved_5a7127b1',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.automodAction_83211784',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.chooseWhatHappensToAPublishedPost_b2e29694',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.couldNotSaveTheAutomodAction_d095dea5',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.keepThePostPublishedTheFlagAppears_01b0cba0',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.recordOnly_c9184072',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.removeThePostFromTheCommunityRight_215c4ec5',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.saveAutomodAction_5f2b209e',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.saving_dc85af8f',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.unpublish_2db04a54',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodFlagsPanel.dismiss_48845bff',
    consumers: ['dotnet', 'swift'],
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.hideThePostUntilAModeratorApproves_4d7a9e12',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'extracted.communities.communityAutomodActionForm.hold_8b0f2c41',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
  {
    key: 'native.swift.communityRows.transparencyCategories.hold',
    consumers: ['dotnet', 'swift'],
    pending: true,
  },
] as const satisfies readonly NativeConsumerManifestEntry[]
