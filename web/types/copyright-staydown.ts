export type CopyrightStaydownMatch = {
  id: string
  image_id: string
  registered_image_id: string
  target_id: string
  uploaded_by_id: string
  uploaded_by_username: string | null
  uploaded_by_is_deleted: boolean | null
  image_placement: { image_id: string; placement_id: string; placement_revision: number } | null
  match_kind: 'exact' | 'perceptual'
  hamming_distance: number
  matched_at: string
}
