import { beginTransaction } from '@data-stores/psql'
import { eraseCopyrightCaseEvidencePage } from '../services/copyright-notices/retention-case-purge-evidence.mts'

type EvidenceOwner = Parameters<typeof eraseCopyrightCaseEvidencePage>[4]

/** Walk the production case-purge evidence pages over the case's email intakes. */
export async function unlinkCopyrightCaseEmailEvidence(noticeId: string): Promise<void> {
  let sourceIndex = 1
  let afterId: string | null = null
  let owner: EvidenceOwner
  for (let tick = 0; tick < 60; tick += 1) {
    await using transaction = await beginTransaction()
    const page = await eraseCopyrightCaseEvidencePage(
      transaction,
      noticeId,
      sourceIndex,
      afterId,
      owner,
      20,
    )
    await transaction.commit()
    if (page.nextSourceIndex > 1) return
    sourceIndex = page.nextSourceIndex
    afterId = page.nextId
    owner = page.evidenceOwner
  }
  throw new Error(`Copyright case ${noticeId} evidence was not unlinked in 60 pages`)
}
