import { describe, expect, it } from 'vitest'
import createLedgerPartitions from '../0100-00-03-ledger-partitions.mts'

describe('ledger partition generation', () => {
  it('creates monthly children for growth ledgers and decision histories without DEFAULT children', () => {
    const sql = createLedgerPartitions()

    expect(sql).not.toContain('PARTITION OF ai_usage_records DEFAULT')
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS community_post_review_changes__p_\d{4}_\d{2}/u)
    expect(sql).not.toContain('PARTITION OF community_post_review_changes DEFAULT')
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS mcp_call_audit_events__p_\d{4}_\d{2}/u)
    expect(sql).not.toContain('PARTITION OF mcp_call_audit_events DEFAULT')
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS post_clearance_changes__p_\d{4}_\d{2}/u)
    expect(sql).not.toContain('PARTITION OF post_clearance_changes DEFAULT')
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS session_referral_attributions__p_\d{4}_\d{2}/u)
    expect(sql).not.toContain('PARTITION OF session_referral_attributions DEFAULT')
  })
})
