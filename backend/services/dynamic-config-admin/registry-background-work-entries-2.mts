import { defineBoundedWorkNamespace } from './registry-bounded-work-entry.mts'
import { dynamicConfigAdminWorkConfig, dynamicConfigAdminWorkMaxValues } from './work-limits.mts'
import { imagesWorkConfig, imagesWorkMaxValues } from '@services/images/work-limits'
import {
  openaiModerationWorkConfig,
  openaiModerationWorkMaxValues,
} from '@services/openai-moderation/work-limits'
import {
  entityCacheWorkConfig,
  entityCacheWorkMaxValues,
  entityCacheWorkMinValues,
} from '@services/entity-cache/work-limits'
import {
  hostnameBlockingWorkConfig,
  hostnameBlockingWorkMaxValues,
} from '@services/hostname-blocking/work-limits'

export const backgroundWorkEntries2 = [
  defineBoundedWorkNamespace({
    namespace: 'images-work-config',
    config: imagesWorkConfig,
    label: 'Images',
    maxValues: imagesWorkMaxValues,
    descriptions: {
      media_audio_bytes: 'Maximum bytes per private audio upload.',
      media_video_bytes: 'Maximum bytes per private video upload.',
      media_daily_cap: 'Upload URLs per person in a rolling day.',
      media_duration_seconds: 'Maximum duration in seconds for private media.',
      media_transcript_person_seconds:
        'Transcribed media seconds per person in a rolling day. Transcription fails closed at the cap.',
      media_transcript_overall_seconds:
        'Transcribed media seconds overall in a rolling day. Transcription fails closed at the cap.',
      media_transcript_attempts:
        'Paid transcription attempts per upload. After the last one the upload stays unpublished.',
      media_transcript_segments:
        'Maximum transcript segments stored for one upload. A longer response is rejected.',
      media_moderation_attempts:
        'Moderation attempts per upload. After the last one the upload stays unpublished.',
      media_moderation_frames:
        'Maximum video frames sampled for moderation. Audio uploads send no frames.',
      media_moderation_request_chars:
        'Maximum transcript characters in one moderation request. A longer transcript is split.',
      cleanup_batch_size: 'Cleanup batch size for images processing.',
      deletion_page_size: 'Posts reset or updates admitted per image deletion page.',
      recovery_threshold_hours: 'Recovery threshold hours for images processing.',
      abandoned_threshold_hours: 'Abandoned threshold hours for images processing.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'openai-moderation-work-config',
    config: openaiModerationWorkConfig,
    label: 'Openai Moderation',
    maxValues: openaiModerationWorkMaxValues,
    descriptions: {
      backfill_batch_size: 'Backfill batch size for openai moderation processing.',
      image_quarantine_batch_size: 'Image quarantine batch size for openai moderation processing.',
      flagged_image_hash_batch_size:
        'Live image rows sharing a flagged hash deleted per continuation page.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'entity-cache-work-config',
    config: entityCacheWorkConfig,
    label: 'Entity Cache',
    maxValues: entityCacheWorkMaxValues,
    minValues: entityCacheWorkMinValues,
    descriptions: {
      bloom_backfill_batch_size: 'Bloom backfill batch size for entity cache processing.',
      delete_keys_per_batch: 'Delete keys per batch for entity cache processing.',
      hostname_invalidation_lease_seconds: 'Lease duration for hostname cache invalidation work.',
      hostname_invalidation_retry_ceiling_seconds:
        'Maximum backoff before retrying hostname cache invalidation.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'hostname-blocking-work-config',
    config: hostnameBlockingWorkConfig,
    label: 'Hostname Blocking',
    maxValues: hostnameBlockingWorkMaxValues,
    descriptions: {
      relation_delete_batch_size: 'Entity relation delete page size for hostname blocking.',
      hostname_scan_batch_size: 'Hostname family scan and subdomain projection page size.',
      url_scan_batch_size: 'URL registry scan page size for hostname blocking.',
      recovery_batch_size: 'Pending hostname block recovery page size.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'dynamic-config-admin-work-config',
    config: dynamicConfigAdminWorkConfig,
    label: 'Dynamic Config Admin',
    maxValues: dynamicConfigAdminWorkMaxValues,
    descriptions: {
      namespace_history_rows:
        'Newest audit revisions returned for one dynamic configuration namespace history.',
    },
  }),
]
