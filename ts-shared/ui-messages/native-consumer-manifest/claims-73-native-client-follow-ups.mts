import type { NativeConsumerManifestEntry } from './types.mts'

/**
 * Text both apps still need: an API key request whose result is unknown (vouchington-clients#1042),
 * a community post that was already decided, and the names of experience templates, attempts and
 * results (vouchington-clients#952). `sign_up_bonus` names both an attempt and a result.
 */
export const NATIVE_CONSUMER_MANIFEST_CLAIMS_73_NATIVE_CLIENT_FOLLOW_UPS = [
  ...[
    'native.apiKeys.resultUnknown',
    'native.communities.postAlreadyDecided',
    'shared.experienceTemplate.credit_card',
    'shared.experienceTemplate.bank_account',
    'shared.experienceTemplate.airline_loyalty',
    'shared.experienceTemplate.university',
    'shared.experienceTemplate.employer',
    'shared.experienceTemplate.citizenship_visa',
    'shared.experienceTemplate.property_management',
    'shared.experienceTemplate.apply',
    'shared.experienceTemplate.credit_limit_increase',
    'shared.experienceTemplate.retention_call',
    'shared.experienceTemplate.sign_up_bonus',
    'shared.experienceTemplate.join',
    'shared.experienceTemplate.redeem',
    'shared.experienceTemplate.status_match',
    'shared.experienceTemplate.financial_aid',
    'shared.experienceTemplate.promotion',
    'shared.experienceTemplate.renew',
    'shared.experienceTemplate.maintenance',
    'shared.experienceTemplate.approved',
    'shared.experienceTemplate.denied',
    'shared.experienceTemplate.pending',
    'shared.experienceTemplate.counter_offer',
    'shared.experienceTemplate.retention_offer',
    'shared.experienceTemplate.offer',
    'shared.experienceTemplate.waitlisted',
    'shared.experienceTemplate.completed',
  ].map(key => ({ key, consumers: ['dotnet', 'swift'], pending: true })),
] as const satisfies readonly NativeConsumerManifestEntry[]
