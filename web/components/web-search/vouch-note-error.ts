export function vouchNoteError(error: unknown) {
  if (typeof error !== 'object' || !error) return null
  if ('code' in error && error.code === 'NOTE_TOO_LONG') return 'shared.webSearch.vouch.noteTooLong'
  if ('code' in error && error.code === 'MODERATION_VIOLATION')
    return 'shared.webSearch.vouch.noteRefused'
  if ('status' in error && error.status === 503) return 'shared.webSearch.vouch.noteUnavailable'
  return null
}
