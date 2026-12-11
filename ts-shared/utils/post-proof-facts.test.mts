import { describe, expect, it } from 'vitest'
import { serializePostProofFacts } from './post-proof-facts.mts'

describe('serializePostProofFacts', () => {
  it('matches the same facts with reordered properties and ratings', () => {
    const first = { topic_id: 'a', rating: 3 }
    const second = { topic_id: 'b', rating: 5 }
    const facts = {
      structured_data: { date: '2026-03-01', limit: { amount: 125, currency: 'usd' } },
      review_topic_ratings: [first, second],
    }
    const initial = serializePostProofFacts(facts)
    expect(
      serializePostProofFacts({
        structured_data: { limit: { currency: 'usd', amount: 125 }, date: '2026-03-01' },
        review_topic_ratings: [second, first],
      }),
    ).toBe(initial)
    expect(
      serializePostProofFacts({
        ...facts,
        review_topic_ratings: [{ ...first, rating: 4 }, second],
      }),
    ).not.toBe(initial)
    expect(serializePostProofFacts({})).toBe('[null,[]]')
  })

  it('binds a proof review to the selected experience template', () => {
    const report = { structured_data: { result: 'approved' } }
    const card = serializePostProofFacts({ ...report, experience_template_key: 'credit_card' })
    const bank = serializePostProofFacts({ ...report, experience_template_key: 'bank_account' })
    expect(card).not.toBe(bank)
  })
})
