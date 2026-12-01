import type { MessageKey, Translator } from '@ts-shared/ui-messages'

const JURISDICTION_LABEL_KEYS: Record<string, MessageKey> = {
  eu_dsa: 'copyright.jurisdiction.eu_dsa',
  other: 'copyright.jurisdiction.other',
  uk: 'copyright.jurisdiction.uk',
  us_dmca: 'copyright.jurisdiction.us_dmca',
}

const JURISDICTION_FALLBACK_LABELS: Record<string, string> = {
  eu_dsa: 'EU DSA',
  other: 'Other',
  uk: 'UK',
  us_dmca: 'US DMCA',
}

export function copyrightJurisdictionLabel(jurisdiction: string, t?: Translator): string {
  if (t) {
    return t(JURISDICTION_LABEL_KEYS[jurisdiction] ?? 'copyright.jurisdiction.other')
  }
  return JURISDICTION_FALLBACK_LABELS[jurisdiction] ?? 'Other'
}

export function copyrightCaseLabel(
  notice: {
    jurisdiction: string
    received_at: string
    claimant: { display_name: string | null } | null
  },
  t?: Translator,
): string {
  const claimant =
    notice.claimant?.display_name?.trim() ||
    (t ? t('copyright.caseLabel.claimantUnavailable') : 'Claimant unavailable')
  return `${copyrightJurisdictionLabel(notice.jurisdiction, t)} · ${notice.received_at.slice(0, 10)} · ${claimant}`
}
