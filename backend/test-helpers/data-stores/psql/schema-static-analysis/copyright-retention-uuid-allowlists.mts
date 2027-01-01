export const COPYRIGHT_RETENTION_UUID_COLUMNS_WITHOUT_KEYS: Array<[string, string]> = [
  [
    'copyright_notice_storage_objects.case_purge_key',
    'Retry key for committed object deletion claims. It outlives the deleted case.',
  ],
  [
    'copyright_notice_operational_retention_cursors.cursor_record_id',
    'Durable UUIDv7 keyset position can outlive the deleted operational row; it is not a relation.',
  ],
  [
    'copyright_notice_operational_retention_cursors.sweep_upper_bound_record_id',
    'Frozen UUIDv7 sweep boundary is synthetic and is not a relation.',
  ],
  [
    'copyright_notice_operational_retention_cursors.cursor_child_id',
    'Bounded thread case-link traversal position may outlive its deleted source row.',
  ],
  [
    'copyright_staydown_entries.exact_backfill_asset_cursor',
    'Keyset position of the exact-copy search over images. The image it names may be deleted later.',
  ],
]
