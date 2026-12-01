const JURISDICTION_LABELS: Record<string, string> = {
  eu_dsa: 'EU DSA',
  uk: 'UK',
  us_dmca: 'US DMCA',
}

export function copyrightJurisdictionLabel(jurisdiction: string): string {
  return JURISDICTION_LABELS[jurisdiction] ?? jurisdiction
}

export function copyrightCaseLabel(notice: {
  jurisdiction: string
  received_at: string
  claimant: { display_name: string | null } | null
}): string {
  return `${copyrightJurisdictionLabel(notice.jurisdiction)} · ${notice.received_at.slice(0, 10)} · ${notice.claimant?.display_name?.trim() || 'Claimant unavailable'}`
}
