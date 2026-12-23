import type { MessageKey, Translator } from '@ts-shared/ui-messages'

const JURISDICTION_LABEL_KEYS: Record<string, MessageKey> = {
  eu_dsa: 'copyright.jurisdiction.eu_dsa',
  other: 'copyright.jurisdiction.other',
  uk: 'copyright.jurisdiction.uk',
  us_dmca: 'copyright.jurisdiction.us_dmca',
}

export function copyrightJurisdictionLabel(jurisdiction: string, t: Translator): string {
  return t(JURISDICTION_LABEL_KEYS[jurisdiction] ?? 'copyright.jurisdiction.other')
}

export function copyrightCaseLabel(
  notice: {
    jurisdiction: string
    received_at: string
    claimant: { display_name: string | null } | null
  },
  t: Translator,
): string {
  const claimant =
    notice.claimant?.display_name?.trim() || t('copyright.caseLabel.claimantUnavailable')
  return `${copyrightJurisdictionLabel(notice.jurisdiction, t)} · ${notice.received_at.slice(0, 10)} · ${claimant}`
}
