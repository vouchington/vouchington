import type { NativeConsumerManifestEntry } from './types.mts'

export const NATIVE_CONSUMER_MANIFEST_CLAIMS_66_MODMAIL_NAMES = [
  'extracted.communities.modmailInbox.anonymousRequest_66f732e1',
  'extracted.communities.modmailInbox.assignedToAssignedmodid_8de12935',
  'extracted.communities.modmailInbox.userSubjectuserid_8254fa04',
  'extracted.threadid.modmailThreadClient.assignedToAssignedmodid_3baaa2ab',
  'extracted.threadid.modmailThreadClient.memberSubjectuserid_d67b2b8c',
  'extracted.threadid.modmailThreadClient.member_7c968fb7',
  'shared.user.deletedUser',
].map(key => ({
  key,
  consumers: ['dotnet', 'swift'],
  pending: true,
})) satisfies readonly NativeConsumerManifestEntry[]
