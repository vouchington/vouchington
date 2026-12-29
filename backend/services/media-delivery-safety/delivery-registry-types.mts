import type { MediaDeliveryRegistryState } from '@modules/aws/media-delivery-registry'

export type ImageDeliveryRecord = {
  state?: string
  media_delivery_registry_record_id: string
  desired_state: MediaDeliveryRegistryState
  placement_id: string
  placement_revision: number
  image_id: string
  s3_key?: string | null
  generation: string
}

export function getMediaDeliveryPath(record: ImageDeliveryRecord): string {
  return `/images/placements/${record.placement_id}/${record.placement_revision}/${record.image_id}`
}
