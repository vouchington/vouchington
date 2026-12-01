import { getCopyrightParticipantNoticeServer } from '@/lib/api/server/copyright-notices'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import type { CopyrightParticipantNoticeDetail } from '@/types/copyright-notices'

/** The notice, when the signed-in viewer is its poster and may still respond under the US process. */
export async function getPosterResponseNotice(
  id: string,
): Promise<CopyrightParticipantNoticeDetail | null> {
  await requireCurrentUser()
  const notice = await getCopyrightParticipantNoticeServer(id)
  if (
    !notice ||
    notice.jurisdiction !== 'us_dmca' ||
    notice.viewer_role !== 'poster' ||
    notice.respondable_target_ids.length === 0
  )
    return null
  return notice
}

/** The notice, when the signed-in viewer may file an EU decision complaint about it. */
export async function getComplaintNotice(
  id: string,
): Promise<CopyrightParticipantNoticeDetail | null> {
  await requireCurrentUser()
  const notice = await getCopyrightParticipantNoticeServer(id)
  if (!notice || notice.jurisdiction !== 'eu_dsa' || !notice.eu.complaint.can_submit) return null
  return notice
}
