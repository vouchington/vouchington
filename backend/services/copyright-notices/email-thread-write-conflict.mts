import { copyrightEmailThreadChangedError } from './email-thread-graph.mts'

/** Map only serialization and the token/source guards that can race thread admission. */
export function throwIfCopyrightEmailThreadWriteConflict(err: unknown): void {
  const failure = err as { code?: string; constraint?: string; message?: string } | null
  if (
    failure?.code === '40001' ||
    failure?.code === '40P01' ||
    (failure?.code === '23503' &&
      [
        'fk_copyright_notice_email_thread_references__token',
        'fk_copyright_notice_email_thread_references__intake',
        'fk_copyright_notice_email_intake_notice_links__matched_token',
        'fk_copyright_email_ancestors__live_reply',
        'fk_copyright_email_ancestors__live_ancestor',
        'fk_copyright_email_links__live_intake',
      ].includes(failure.constraint ?? '')) ||
    (failure?.code === '23514' &&
      (failure.message === 'copyright email intake is under retention erasure' ||
        failure.message === 'retired copyright email intake cannot accept thread facts' ||
        failure.message === 'erased copyright case cannot acquire an email intake' ||
        failure.message ===
          'reviewed copyright email intake cannot be linked as thread correspondence'))
  )
    throw copyrightEmailThreadChangedError(err)
}
