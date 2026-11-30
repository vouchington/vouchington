import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'
import { parseCopyrightDsaSorDatabaseFrom } from './dsa-start-date.mts'

export const COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX = 256

/**
 * Audited operator switches for copyright handling. Each field ships with the code that reads it;
 * defaults keep launch moderator-first, so any automation must be switched on deliberately.
 */
export const copyrightConfig = new DynamicConfig({
  key: 'copyright',
  fieldTypes: {
    automaticProvisionalWithholding: 'boolean',
    automaticProvisionalWithholdingSince: 'string',
    reviewTargetMinutes: 'number',
    evidenceRetentionDeletion: 'boolean',
    claimantMisuseWindowSize: 'number',
    emailThreadGraphMaxRows: 'number',
    staffEmailQueueInspectedRowCap: 'number',
    claimantTargetsMax: 'number',
    staydownMatching: 'boolean',
    trustedFlaggerPriority: 'boolean',
    dsaTransparencyReports: 'boolean',
    dsaSorDatabase: 'boolean',
    dsaSorDatabaseFrom: 'string',
    mcpDecisionTools: 'boolean',
    automaticWithholdingMinTrustTier: 'number',
    automaticWithholdingMinAccountAgeDays: 'number',
    automaticWithholdingClaimantDailyCap: 'number',
    automaticWithholdingPosterDailyCap: 'number',
  },
  defaultFields: {
    automaticProvisionalWithholding: false,
    automaticProvisionalWithholdingSince: '',
    // 0 means unset: no review-target page until an operator records an approved target.
    reviewTargetMinutes: 0,
    evidenceRetentionDeletion: true,
    claimantMisuseWindowSize: 1000,
    emailThreadGraphMaxRows: 1000,
    staffEmailQueueInspectedRowCap: COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
    claimantTargetsMax: 20,
    staydownMatching: false,
    trustedFlaggerPriority: false,
    dsaTransparencyReports: false,
    dsaSorDatabase: false,
    dsaSorDatabaseFrom: '',
    mcpDecisionTools: false,
    // -1 means unset: automatic withholding is refused until an operator approves every gate.
    automaticWithholdingMinTrustTier: -1,
    automaticWithholdingMinAccountAgeDays: -1,
    automaticWithholdingClaimantDailyCap: -1,
    automaticWithholdingPosterDailyCap: -1,
  },
})

/** Project the on-period only for a real switch transition; unrelated edits retain it. */
export function deriveAutomaticWithholdingSince(
  previousEnabled: unknown,
  nextEnabled: unknown,
  at: Date,
): string | undefined {
  if (previousEnabled === nextEnabled) return undefined
  return nextEnabled === true ? at.toISOString() : ''
}

export type AutomaticWithholdingThresholds = {
  minTrustTier: number
  minAccountAgeDays: number
  claimantDailyCap: number
  posterDailyCap: number
}

/** Total intake and ancestor-edge rows a staff promotion may inspect for automatic threading. */
export async function getCopyrightEmailThreadGraphMaxRows(): Promise<number> {
  await copyrightConfig.waitForInitialization()
  const value = copyrightConfig.getFields().emailThreadGraphMaxRows
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 1000
}

export function getCopyrightStaffEmailQueueInspectedRowCap(): number {
  return getBoundedPositiveIntegerField(copyrightConfig, 'staffEmailQueueInspectedRowCap', {
    defaultValue: COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
    maxValue: COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
  })
}

/**
 * Whether a clear anti-spam screen of a signed-in notice may withhold its targets before a
 * moderator reviews it. Off keeps every notice in the staff queue until a moderator decides.
 */
export async function isAutomaticProvisionalWithholdingEnabled(): Promise<boolean> {
  await copyrightConfig.waitForInitialization()
  return copyrightConfig.getFields().automaticProvisionalWithholding === true
}

/**
 * The operator-approved abuse gates that must pass before an automated assessment may withhold, or
 * null while any of them is unset (-1) or malformed. Null fails closed: nothing is withheld
 * automatically and the notice stays with a moderator. Zero is a real value.
 */
export async function getAutomaticWithholdingThresholds(): Promise<AutomaticWithholdingThresholds | null> {
  await copyrightConfig.waitForInitialization()
  const fields = copyrightConfig.getFields()
  const values = [
    fields.automaticWithholdingMinTrustTier,
    fields.automaticWithholdingMinAccountAgeDays,
    fields.automaticWithholdingClaimantDailyCap,
    fields.automaticWithholdingPosterDailyCap,
  ]
  if (!values.every(value => typeof value === 'number' && Number.isInteger(value) && value >= 0)) {
    return null
  }
  const [minTrustTier, minAccountAgeDays, claimantDailyCap, posterDailyCap] = values as number[]
  return { minTrustTier, minAccountAgeDays, claimantDailyCap, posterDailyCap }
}

/**
 * The operator-approved minutes a case may wait for a moderator before the review-target sweep
 * pages, or null while the target is unset (0).
 */
export async function getCopyrightReviewTargetMinutes(): Promise<number | null> {
  await copyrightConfig.waitForInitialization()
  const minutes = copyrightConfig.getFields().reviewTargetMinutes
  return typeof minutes === 'number' && minutes > 0 ? minutes : null
}

/** Operator pause switch for the approved legal case purge. */
export async function isCopyrightEvidenceRetentionDeletionEnabled(): Promise<boolean> {
  await copyrightConfig.waitForInitialization()
  return copyrightConfig.getFields().evidenceRetentionDeletion === true
}

/**
 * Whether media a moderator confirmed as infringing is hashed into the staydown registry, and
 * whether new uploads are matched against it. Off by default: DSM Article 17(4)(b)-(c) staydown
 * binds only an online content-sharing service provider, which the owner must decide Voucha is.
 */
export async function isCopyrightStaydownMatchingEnabled(): Promise<boolean> {
  await copyrightConfig.waitForInitialization()
  return copyrightConfig.getFields().staydownMatching === true
}

/** Receipt-time matches exist regardless; priority remains disabled until explicitly enabled. */
export async function isCopyrightTrustedFlaggerPriorityEnabled(): Promise<boolean> {
  await copyrightConfig.waitForInitialization()
  return copyrightConfig.getFields().trustedFlaggerPriority === true
}

/** Reporting remains unavailable until the operator explicitly enables it. */
export async function isCopyrightDsaTransparencyReportsEnabled(): Promise<boolean> {
  await copyrightConfig.waitForInitialization()
  return copyrightConfig.getFields().dsaTransparencyReports === true
}

/** Public DSA statement submissions remain disabled until explicitly enabled by an operator. */
export async function isCopyrightDsaSorDatabaseEnabled(): Promise<boolean> {
  await copyrightConfig.waitForInitialization()
  return copyrightConfig.getFields().dsaSorDatabase === true
}

/** UTC day after the Article 19 exemption, or null while unset or malformed. */
export async function getCopyrightDsaSorDatabaseFrom(): Promise<Date | null> {
  await copyrightConfig.waitForInitialization()
  return parseCopyrightDsaSorDatabaseFrom(copyrightConfig.getFields().dsaSorDatabaseFrom)
}

/** Administrative MCP decision tools remain undiscoverable until explicitly enabled. */
export async function isCopyrightMcpDecisionToolsEnabled(): Promise<boolean> {
  await copyrightConfig.waitForInitialization()
  return copyrightConfig.getFields().mcpDecisionTools === true
}

export const COPYRIGHT_CLAIMANT_MISUSE_WINDOW_MAX = 10_000

/** Notices inspected independently for each claimant in a staff misuse summary. */
export async function getCopyrightClaimantMisuseWindowSize(): Promise<number> {
  await copyrightConfig.waitForInitialization()
  return getBoundedPositiveIntegerField(copyrightConfig, 'claimantMisuseWindowSize', {
    defaultValue: 1000,
    maxValue: COPYRIGHT_CLAIMANT_MISUSE_WINDOW_MAX,
  })
}

/**
 * Hard max of the claimant-targets cap. Stored intakes are read back with this bound and the
 * static request schemas admit up to it, so lowering the configured cap never hides stored rows.
 */
export const COPYRIGHT_CLAIMANT_TARGETS_MAX = 50

/** Hosted images one copyright notice form may identify. */
export function getCopyrightClaimantTargetsMax(): number {
  return getBoundedPositiveIntegerField(copyrightConfig, 'claimantTargetsMax', {
    defaultValue: 20,
    maxValue: COPYRIGHT_CLAIMANT_TARGETS_MAX,
  })
}
