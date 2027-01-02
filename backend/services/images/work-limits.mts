import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaultFields = {
  media_audio_bytes: 104857600,
  media_video_bytes: 524288000,
  media_daily_cap: 10,
  media_duration_seconds: 600,
  media_transcript_person_seconds: 3600,
  media_transcript_overall_seconds: 36000,
  media_transcript_attempts: 3,
  media_transcript_segments: 4000,
  media_moderation_attempts: 3,
  media_moderation_frames: 3,
  media_moderation_request_chars: 8000,
  cleanup_batch_size: 100,
  deletion_page_size: 100,
  recovery_threshold_hours: 1,
  abandoned_threshold_hours: 24,
}

/** Hard ceilings for the current runtime configuration contract. */
export const imagesWorkMaxValues = {
  media_audio_bytes: 268435456,
  media_video_bytes: 1073741824,
  media_daily_cap: 100,
  media_duration_seconds: 3600,
  media_transcript_person_seconds: 86400,
  media_transcript_overall_seconds: 864000,
  media_transcript_attempts: 10,
  media_transcript_segments: 4000,
  media_moderation_attempts: 10,
  media_moderation_frames: 8,
  media_moderation_request_chars: 16000,
  cleanup_batch_size: 1000,
  deletion_page_size: 1000,
  recovery_threshold_hours: 72,
  abandoned_threshold_hours: 240,
}

export const imagesWorkConfig = new DynamicConfig({
  key: 'images-work-config',
  fieldTypes: {
    media_audio_bytes: 'number',
    media_video_bytes: 'number',
    media_daily_cap: 'number',
    media_duration_seconds: 'number',
    media_transcript_person_seconds: 'number',
    media_transcript_overall_seconds: 'number',
    media_transcript_attempts: 'number',
    media_transcript_segments: 'number',
    media_moderation_attempts: 'number',
    media_moderation_frames: 'number',
    media_moderation_request_chars: 'number',
    cleanup_batch_size: 'number',
    deletion_page_size: 'number',
    recovery_threshold_hours: 'number',
    abandoned_threshold_hours: 'number',
  },
  defaultFields,
})

export function getImagesWorkLimit(field: keyof typeof defaultFields): number {
  return getBoundedPositiveIntegerField(imagesWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: imagesWorkMaxValues[field],
  })
}
