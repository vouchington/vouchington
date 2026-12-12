/* v8 ignore start -- exact schema contracts and their reviewed rationales */
export const VOTE_RETENTION_BOUNDED_TABLES = new Map<string, string>([
  [
    'vote_ballot_cleanup_cursors',
    'One persisted scan position per ballot family in the fixed vote_ballot_cleanup_families enum.',
  ],
  [
    'user_agent_string_cleanup_candidates',
    'Session and ballot lifecycle and new lookup inserts enqueue candidate FKs; each cleanup reads one indexed, capped candidate page.',
  ],
])

export const VOTE_RETENTION_UUID_COLUMNS_WITHOUT_KEYS = new Map<string, string>([
  [
    'vote_ballot_cleanup_cursors.cursor_vote_id',
    'UUIDv7 keyset position survives deletion of its scanned ballot; it is not a relationship.',
  ],
  [
    'vote_ballot_cleanup_cursors.sweep_cutoff_id',
    'Frozen exclusive UUIDv7 sweep end is a range checkpoint, not a ballot relationship.',
  ],
])
