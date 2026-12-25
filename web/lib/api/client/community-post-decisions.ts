'use client'
import { clientApi } from './instance'

// A decision on a waiting post names the version the moderator saw, and fails with 409 once it has
// changed.
export function approvePost(
  idOrSlug: string,
  postId: string,
  reviewVersion: string | undefined,
  reasonCode?: string,
): Promise<void> {
  return clientApi.patch(`/api/v1/communities/${idOrSlug}/posts/${postId}`, {
    status: 'approved',
    review_version: reviewVersion,
    ...(reasonCode ? { reason_code: reasonCode } : {}),
  })
}

// Platform staff decisions need a stable reason code. Community moderators send none when they
// approve or reject; unpublishing always sends one.
export const STAFF_APPROVED_REASON_CODE = 'staff_approved'
export const STAFF_PRIVATE_NOTE_MAX_LENGTH = 4000
export const MODERATOR_REASON_MAX_LENGTH = 1000
// The server reads a moderator's text as `reason` (shown to the author on a rejected waiting
// post) and a staff member's as `private_note` (never shown to the author). It ignores `reason`
// from staff.
export function rejectPost(
  idOrSlug: string,
  postId: string,
  { isStaff, text, reviewVersion }: { isStaff: boolean; text: string; reviewVersion?: string },
): Promise<void> {
  const privateNote = text.trim()
  return clientApi.patch(`/api/v1/communities/${idOrSlug}/posts/${postId}`, {
    status: 'rejected',
    ...(isStaff
      ? { reason_code: 'staff_rejected', ...(privateNote ? { private_note: privateNote } : {}) }
      : { reason: text, review_version: reviewVersion }),
  })
}

// The server stores a private note only from staff, and no reason from anyone when unpublishing.
export function unpublishCommunityPost(
  idOrSlug: string,
  postId: string,
  note?: { isStaff: boolean; text: string },
): Promise<void> {
  const privateNote = note?.isStaff ? note.text.trim() : ''
  return clientApi.patch(`/api/v1/communities/${idOrSlug}/posts/${postId}`, {
    status: 'unpublished',
    reason_code: 'staff_unpublished',
    ...(privateNote ? { private_note: privateNote } : {}),
  })
}
