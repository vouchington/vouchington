/** Actor snapshots and client revision tokens can outlive their corresponding history. */
export const MODERATION_LIFECYCLE_UUID_COLUMNS_WITHOUT_KEYS = new Map<string, string>([
  ['moderation_appeals.approved_by_id', 'Audit ownership survives moderator deletion.'],
  [
    'moderation_appeals.edited_by_id',
    'Lifecycle ownership FK; survives moderator deletion as audit record.',
  ],
  [
    'moderation_appeals.lifecycle_revision_token',
    'Opaque current revision token for released clients; the audit event can expire independently.',
  ],
  [
    'moderation_appeal_resolution_runs.draft_revision_token',
    'Opaque revision token from the exact completed draft, retained with the run outcome.',
  ],
  [
    'moderation_appeals.resolved_by_id',
    'Lifecycle ownership FK; survives moderator deletion as audit record.',
  ],
  ['post_dispute_annotations.removed_by_id', 'Audit snapshot survives user deletion.'],
  [
    'post_proofs.review_token',
    'Opaque proof revision token compared only within the post already identified by its primary key.',
  ],
  [
    'review_dispute_lifecycle_changes.changed_by_id',
    'Audit snapshot intentionally survives user deletion.',
  ],
  [
    'review_disputes.approved_by_id',
    'Lifecycle ownership FK; survives moderator deletion as audit record.',
  ],
  [
    'review_disputes.edited_by_id',
    'Lifecycle ownership FK; survives moderator deletion as audit record.',
  ],
  [
    'review_disputes.lifecycle_revision_token',
    'Opaque revision checked only for this dispute. The corresponding audit event can expire independently.',
  ],
  [
    'review_disputes.resolved_by_id',
    'Lifecycle ownership FK; survives moderator deletion as audit record.',
  ],
])
