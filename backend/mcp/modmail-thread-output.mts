import type { ModmailThread } from '@services/modmail/types'

/** The MCP thread schema excludes web display names. */
export function modmailThreadOutput(thread: ModmailThread) {
  const { subject_username: _subject, assigned_moderator_username: _assignee, ...output } = thread
  return output
}
