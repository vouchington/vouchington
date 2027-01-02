import { geminiBatchRegistryEntry } from './registry-gemini-entry.mts'
import { communityAgentPromptsRegistryEntry } from './registry-community-agent-prompts-entry.mts'
import { appAttestationConfig } from '@services/app-attestation/config'
import { turnstileConfig } from '@services/captcha/config'
import { admissionLimitRegistryEntries } from './registry-community-membership-entry.mts'
import { postContentLimitsRegistryEntry } from './registry-post-content-limits-entry.mts'
import { userProductLimitsRegistryEntry } from './registry-user-product-limits-entry.mts'
import { recaptchaConfig } from '@services/recaptcha/config'
import { readerConfig, readerMaxValues } from '@services/rss-feed-items/reader-limits'
import { requestClientInfoConfig } from '@services/request-client-info/config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import { validateRequestSigningModeConfig } from './product-config-validators.mts'

export const coreDynamicConfigRegistryEntries = [
  ...admissionLimitRegistryEntries,
  communityAgentPromptsRegistryEntry,
  defineDynamicConfigNamespace({
    namespace: 'request-client-info',
    label: 'Request Client Information',
    description: 'Validation and enforcement for first-party API client metadata.',
    config: requestClientInfoConfig,
    access: { update_roles: ['developer'] },
    fields: {
      enforcement_enabled: { description: 'Require valid client and trusted device metadata.' },
    },
  }),
  defineDynamicConfigNamespace({
    namespace: 'app-attestation-config',
    label: 'App Attestation',
    description: 'Apple App Attest verification controls for the iOS app.',
    config: appAttestationConfig,
    access: { update_roles: [] },
    fields: {
      enabled: { description: 'Enable Apple App Attest verification endpoints.' },
      require_attestation_for_bypass: {
        description:
          'Require a verified App Attest assertion to bypass Turnstile on gated endpoints. When false, attestation is accepted but not required.',
      },
      allow_development_attestation: {
        description: 'Accept debug/TestFlight App Attest attestations. Disable in production.',
      },
      request_signing_mode: {
        description:
          "Per-request ECDSA signing mode for attested iOS devices. 'off' = disabled; 'observe' = verify and log failures but do not block; 'enforce' = reject requests with invalid or missing signatures.",
      },
      allow_unattested_native_mcp_mint: {
        description:
          'Allow native sessions without a registered App Attest key to mint member MCP tokens. A registered key always requires a valid assertion.',
      },
    },
    validate: validateRequestSigningModeConfig,
  }),
  defineDynamicConfigNamespace({
    namespace: 'recaptcha-config',
    label: 'reCAPTCHA',
    description: 'Runtime reCAPTCHA Enterprise assessment and blocking controls.',
    config: recaptchaConfig,
    access: { update_roles: [] },
    fields: {
      enabled: { description: 'Call reCAPTCHA Enterprise assessment APIs for eligible requests.' },
      blocking_enabled: { description: 'Reject low-score requests instead of logging only.' },
      block_threshold: {
        description: 'Minimum acceptable reCAPTCHA Enterprise score.',
        minValue: 0,
        maxValue: 1,
      },
    },
  }),
  defineDynamicConfigNamespace({
    namespace: 'turnstile-config',
    label: 'Turnstile',
    description: 'Staging-only Turnstile always-approve kill switch. Production ignores it.',
    config: turnstileConfig,
    access: { update_roles: [] },
    fields: {
      always_approve: { description: 'Staging skip of siteverify and missing-token checks.' },
    },
  }),
  postContentLimitsRegistryEntry,
  defineDynamicConfigNamespace({
    namespace: 'reader-config',
    label: 'Reader',
    description: 'Controls page sizes, automatic loading and read tracking in the web reader.',
    config: readerConfig,
    access: { update_roles: ['developer'] },
    fields: {
      empty_page_limit: {
        description: 'Consecutive empty pages before the reader waits for Load more.',
        integer: true,
        minValue: 1,
        maxValue: readerMaxValues.empty_page_limit,
      },
      inline_page_size: {
        description: 'Items per page with full article bodies.',
        integer: true,
        minValue: 1,
        maxValue: readerMaxValues.inline_page_size,
      },
      compact_page_size: {
        description: 'Items per page in compact view.',
        integer: true,
        minValue: 1,
        maxValue: readerMaxValues.compact_page_size,
      },
      read_batch_size: {
        description: 'Most read marks the inline reader sends in one request.',
        integer: true,
        minValue: 1,
        maxValue: readerMaxValues.read_batch_size,
      },
      read_delay_ms: {
        description: 'Milliseconds the inline reader waits to gather read marks before sending.',
        integer: true,
        minValue: 1,
        maxValue: readerMaxValues.read_delay_ms,
      },
      scroll_window_ms: {
        description:
          'Milliseconds after a wheel, touch or arrow key in which a scroll counts as reading.',
        integer: true,
        minValue: 1,
        maxValue: readerMaxValues.scroll_window_ms,
      },
      max_jump_percent: {
        description:
          'Largest move past the end of an article, as a percent of the screen height, that marks it read.',
        integer: true,
        minValue: 1,
        maxValue: readerMaxValues.max_jump_percent,
      },
    },
  }),
  userProductLimitsRegistryEntry,
  geminiBatchRegistryEntry,
]
