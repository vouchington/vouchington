import { describe, expect, it } from 'vitest'
import { getLocalizedFooterText, getLocalizedSignoff } from './locale.mts'

describe('shared catalog helpers', () => {
  it.each([
    ['en', '© 2026 Vouchington. All rights reserved.', '- The Vouchington Team'],
    ['es', '© 2026 Vouchington. Todos los derechos reservados.', '- El equipo de Vouchington'],
    ['fr', '© 2026 Vouchington. Tous droits réservés.', "- L'équipe Vouchington"],
    ['pt', '© 2026 Vouchington. Todos os direitos reservados.', '- A equipe Vouchington'],
  ] as const)('owns %s footer and signoff copy', (locale, footer, signoff) => {
    expect(getLocalizedFooterText(locale, '2026')).toBe(footer)
    expect(getLocalizedSignoff(locale)).toBe(signoff)
  })
})
