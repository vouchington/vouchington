import { changedFields } from '@/lib/changed-fields'
import type { ReferralLinkValidationRule } from '@/lib/api/client/referral-link-validations'
import type { RuleType } from './rule-type-select'

export function ruleDraft(rule?: ReferralLinkValidationRule | null) {
  const ruleType: RuleType = rule?.is_invalid_referral_link_url
    ? 'blocked'
    : rule?.is_referral_link_url
      ? 'valid'
      : 'block-non-referral'
  return {
    hostname: rule?.hostname ?? '',
    pathname: rule?.pathname ?? '',
    ruleType,
    userErrorText: rule?.user_error_text ?? '',
    exampleUrlsText: (rule?.example_urls ?? []).join('\n'),
  }
}

export function ruleInput({
  hostname,
  pathname,
  ruleType,
  userErrorText,
  exampleUrlsText,
}: ReturnType<typeof ruleDraft>) {
  const urls = exampleUrlsText
    .split('\n')
    .map(url => url.trim())
    .filter(Boolean)
  return {
    hostname: hostname.trim(),
    pathname: pathname.trim(),
    is_referral_link_url: ruleType !== 'block-non-referral',
    is_invalid_referral_link_url: ruleType === 'blocked',
    user_error_text: userErrorText.trim() || null,
    example_urls: urls.length ? urls : null,
  }
}

export function ruleChanges(
  saved: ReturnType<typeof ruleDraft>,
  draft: ReturnType<typeof ruleDraft>,
) {
  const input = ruleInput(draft)
  const changes = changedFields(ruleInput(saved), input)
  // Both flags encode one choice, even when only one bit changed locally.
  if (draft.ruleType !== saved.ruleType) {
    changes.is_referral_link_url = input.is_referral_link_url
    changes.is_invalid_referral_link_url = input.is_invalid_referral_link_url
  }
  return changes
}
