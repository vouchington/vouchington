import { describe, expect, it } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { copyrightCaseLabel, copyrightJurisdictionLabel } from './copyright-case-label'

describe('copyrightJurisdictionLabel', () => {
  it('maps every canonical jurisdiction and falls back cleanly without leaking raw codes', () => {
    expect(copyrightJurisdictionLabel('us_dmca')).toBe('US DMCA')
    expect(copyrightJurisdictionLabel('eu_dsa')).toBe('EU DSA')
    expect(copyrightJurisdictionLabel('uk')).toBe('UK')
    expect(copyrightJurisdictionLabel('other')).toBe('Other')
    expect(copyrightJurisdictionLabel('unexpected_jurisdiction')).toBe('Other')
  })

  it('uses the provided translator for localized labels and fallback', () => {
    const t = createTranslator('es', {
      copyright: {
        jurisdiction: {
          us_dmca: 'DMCA de EE. UU.',
          eu_dsa: 'DSA de la UE',
          uk: 'Reino Unido',
          other: 'Otra',
        },
        caseLabel: {
          claimantUnavailable: 'Reclamante no disponible',
        },
      },
    })

    expect(copyrightJurisdictionLabel('us_dmca', t)).toBe('DMCA de EE. UU.')
    expect(copyrightJurisdictionLabel('other', t)).toBe('Otra')
    expect(copyrightJurisdictionLabel('unknown_code', t)).toBe('Otra')
    expect(
      copyrightCaseLabel(
        {
          jurisdiction: 'eu_dsa',
          received_at: '2026-09-01T10:00:00.000Z',
          claimant: { display_name: '   ' },
        },
        t,
      ),
    ).toBe('DSA de la UE · 2026-09-01 · Reclamante no disponible')
  })
})
