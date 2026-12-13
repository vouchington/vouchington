import { describe, expect, it } from 'vitest'
import { parseCopyrightCounterNoticeGuidance } from './counter-notice-guidance.mts'
import { parseCopyrightLegalHoldGuidance } from './legal-hold-guidance.mts'

const contracts = [
  {
    name: 'counter-notice',
    parse: parseCopyrightCounterNoticeGuidance,
    listKey: 'elements',
    itemKey: 'element',
    checklist: [
      'signature',
      'material_identification',
      'has_good_faith_statement',
      'contact_and_jurisdiction_consent',
    ],
    riskKind: 'material_mismatch',
    error: 'Invalid copyright counter-notice guidance',
  },
  {
    name: 'legal-hold',
    parse: parseCopyrightLegalHoldGuidance,
    listKey: 'criteria',
    itemKey: 'criterion',
    checklist: [
      'is_from_original_claimant',
      'proceeding_kind',
      'commenced_at',
      'received_by_designated_agent_at',
      'is_same_material',
    ],
    riskKind: 'claimant_mismatch',
    error: 'Invalid copyright legal-hold guidance',
  },
]

const riskNotes = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    kind: 'other',
    note: `Distinct staff review note ${index}.`,
  }))

describe.each(contracts)('copyright $name guidance parser', contract => {
  const checklist = contract.checklist.map(item => ({
    [contract.itemKey]: item,
    status: 'present',
    gap: null,
  }))
  const summary = 'Review the statutory statements and the exact material covered.'
  const base = { summary, [contract.listKey]: checklist, risk_notes: [] }
  const withChecklist = (items: readonly unknown[]) => ({ ...base, [contract.listKey]: items })
  const withFirstItem = (fields: Record<string, unknown>) =>
    withChecklist([{ ...checklist[0], ...fields }, ...checklist.slice(1)])
  const riskNote = { kind: contract.riskKind, note: 'The record needs staff comparison.' }

  it('accepts the exact statutory checklist, all statuses, and bounded staff-only notes', () => {
    const guidance = {
      ...base,
      [contract.listKey]: checklist.map((item, index) => {
        if (index === 1) return { ...item, status: 'unclear', gap: 'Needs staff comparison.' }
        if (index === 3) return { ...item, status: 'missing' }
        return item
      }),
      risk_notes: riskNotes(6),
    }
    expect(contract.parse(guidance)).toEqual(guidance)
  })
  it('accepts supported statuses with null gaps', () => {
    const guidance = withChecklist(
      checklist
        .with(1, { ...checklist[1]!, status: 'missing' })
        .with(2, { ...checklist[2]!, status: 'unclear' }),
    )
    expect(contract.parse(guidance)).toEqual(guidance)
  })
  it.each([
    ['a missing object', null],
    ['an array', []],
    ['a string', 'restore'],
    ['an extra top-level key', { ...base, decision: 'restore' }],
    ['a missing top-level key', { summary, [contract.listKey]: checklist }],
    ['a suggested action', { ...base, suggested_action: 'approve' }],
    ['a blank summary', { ...base, summary: '   ' }],
    ['an oversized summary', { ...base, summary: 'x'.repeat(2001) }],
    ['a missing checklist item', withChecklist(checklist.slice(0, -1))],
    ['a duplicated checklist item', withChecklist(checklist.with(3, checklist[0]!))],
    ['an unknown checklist item', withFirstItem({ [contract.itemKey]: 'unknown_statutory_item' })],
    ['an unsupported status', withFirstItem({ status: 'compliant' })],
    ['an empty gap', withFirstItem({ gap: '' })],
    ['an oversized gap', withFirstItem({ gap: 'x'.repeat(1001) })],
    ['a non-text gap', withFirstItem({ gap: false })],
    ['an extra checklist key', withFirstItem({ evidence: 'private' })],
    ['non-array risk notes', { ...base, risk_notes: {} }],
    ['more than six risk notes', { ...base, risk_notes: riskNotes(7) }],
    ['a duplicate risk note', { ...base, risk_notes: [riskNote, riskNote] }],
    ['an unknown risk kind', { ...base, risk_notes: [{ ...riskNote, kind: 'legal_conclusion' }] }],
    ['an empty risk note', { ...base, risk_notes: [{ ...riskNote, note: '   ' }] }],
    ['an oversized risk note', { ...base, risk_notes: [{ ...riskNote, note: 'x'.repeat(1001) }] }],
    ['an extra risk-note key', { ...base, risk_notes: [{ ...riskNote, severity: 'high' }] }],
  ])('rejects %s', (_label, guidance) => {
    expect(() => contract.parse(guidance)).toThrow(contract.error)
  })
})
