import { describe, expect, it } from 'vitest'
import { testCopyrightFormGuidance } from '@voucha/test-helpers/services/copyright-notices/form-guidance'
import { parseCopyrightFormGuidance } from './form-screening-guidance.mts'

const { elements, summary, suggested_action } = testCopyrightFormGuidance
const withFirstElement = (fields: Record<string, unknown>) => ({
  ...testCopyrightFormGuidance,
  elements: [{ ...elements[0], ...fields }, ...elements.slice(1)],
})

const riskNote = { kind: 'abuse_signal', note: 'Repeated filings against one poster.' }
const riskNotes = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ ...riskNote, note: `Signal ${index}.` }))

describe('copyright form guidance parser', () => {
  it('accepts the complete six-element checklist with bounded notes', () => {
    const guidance = {
      ...testCopyrightFormGuidance,
      elements: elements.with(1, {
        element: 'work_identification',
        status: 'unclear',
        gap: 'No URL.',
      }),
      risk_notes: riskNotes(6),
      suggested_action: 'escalate_to_owner',
    }
    expect(parseCopyrightFormGuidance(guidance)).toEqual(guidance)
  })

  it.each([
    ['a missing object', null],
    ['an array', []],
    ['a string', 'approve_intake'],
    ['an extra top-level key', { ...testCopyrightFormGuidance, decision: 'takedown' }],
    ['a missing top-level key', { summary, elements, suggested_action }],
    ['an empty summary', { ...testCopyrightFormGuidance, summary: '   ' }],
    ['an oversized summary', { ...testCopyrightFormGuidance, summary: 'x'.repeat(2001) }],
    ['an unknown action', { ...testCopyrightFormGuidance, suggested_action: 'takedown' }],
    ['a missing element', { ...testCopyrightFormGuidance, elements: elements.slice(0, -1) }],
    [
      'a duplicated element',
      { ...testCopyrightFormGuidance, elements: elements.with(5, elements[0]!) },
    ],
    ['an unknown element', withFirstElement({ element: 'fee' })],
    ['an unknown status', withFirstElement({ status: 'valid' })],
    ['an empty gap', withFirstElement({ gap: '' })],
    ['an oversized gap', withFirstElement({ gap: 'x'.repeat(1001) })],
    ['an extra element key', withFirstElement({ excerpt: 'x' })],
    ['non-array risk notes', { ...testCopyrightFormGuidance, risk_notes: {} }],
    ['too many risk notes', { ...testCopyrightFormGuidance, risk_notes: riskNotes(7) }],
    ['a duplicated risk note', { ...testCopyrightFormGuidance, risk_notes: [riskNote, riskNote] }],
    [
      'an unknown risk kind',
      { ...testCopyrightFormGuidance, risk_notes: [{ ...riskNote, kind: 'infringement' }] },
    ],
    [
      'an oversized risk note',
      { ...testCopyrightFormGuidance, risk_notes: [{ ...riskNote, note: 'x'.repeat(1001) }] },
    ],
    [
      'an extra risk note key',
      { ...testCopyrightFormGuidance, risk_notes: [{ ...riskNote, severity: 'high' }] },
    ],
  ])('rejects %s', (_label, guidance) => {
    expect(() => parseCopyrightFormGuidance(guidance)).toThrow('Invalid copyright form guidance')
  })
})
