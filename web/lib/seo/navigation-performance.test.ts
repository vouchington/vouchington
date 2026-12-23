import { describe, expect, it } from 'vitest'
import { serializeSpeculationRules } from './navigation-performance'

describe('navigation performance helpers', () => {
  it('serializes conservative prefetch-only speculation rules', () => {
    const rules = JSON.parse(serializeSpeculationRules()) as {
      prefetch: Array<{
        eagerness: string
        expects_no_vary_search: string
        where: { and: Array<Record<string, unknown>> }
      }>
    }

    expect(rules.prefetch).toHaveLength(1)
    expect(rules.prefetch[0]?.eagerness).toBe('conservative')
    expect(rules.prefetch[0]?.expects_no_vary_search).toBe(
      'params=("utm_source" "utm_medium" "utm_campaign" "utm_term" "utm_content" "gclid" "gbraid" "wbraid" "dclid" "fbclid" "msclkid" "ttclid" "twclid" "srsltid" "igshid" "igsh" "_gl" "mc_cid" "mc_eid"), key-order',
    )
    expect(rules.prefetch[0]?.where.and).toContainEqual({ href_matches: '/*' })
    expect(rules.prefetch[0]?.where.and).toContainEqual({ not: { href_matches: '/api/*' } })
    expect(rules.prefetch[0]?.where.and).toContainEqual({ not: { href_matches: '/my/*' } })
    expect(rules.prefetch[0]?.where.and).toContainEqual({
      not: { selector_matches: 'a[data-no-speculation]' },
    })
    expect(rules).not.toHaveProperty('prerender')
  })
})
