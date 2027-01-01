import { sanitizePromptInjection, wrapExternalContent } from '@jongleberry/vurst-prompt'
import {
  adminOutputSchema as packageAdminOutputSchema,
  filterPrivateOutputFields as packageFilterPrivateOutputFields,
  wrapUntrustedOutput,
} from '@vouchington/mcp-server/untrusted'

/** The text of a topic claim that a person wrote: its names, its evidence and the reasons given. */
export const topicClaimFields = {
  untrusted: new Set([
    'topic_name',
    'claimant_username',
    'claimant_display_name',
    'claimed_role',
    'evidence',
    'rejection_reason',
    'revocation_reason',
  ]),
  private: new Set<string>(),
}

const UNTRUSTED_FIELDS = new Set([
  ...topicClaimFields.untrusted,
  'reason',
  'summary',
  'gap',
  'rationale',
  'explanation',
  'structured_output',
  'input_data',
  'error_message',
  'note',
  'reported_note',
  'reporter_username',
  'username',
  'account_username',
  'uploaded_by_username',
  'verified_display_name',
  'text',
  'appeal_reason',
  'ai_public_response',
  'ai_internal_response',
  'claim_text',
  'details',
  'public_message',
  'issued_by_username',
  'body',
  'body_text',
  'private_note',
  'description',
  'title',
  'markdown',
  'markdown_preview',
  'public_response',
  'internal_notes',
  'ai_summary_markdown',
  'cluster_reason',
  'css_selectors_to_remove',
  'link_text_content_to_remove',
  'link_hrefs_to_remove',
  'content_selectors',
  'work_description',
  'display_name',
  'contact',
  'statement',
  'category_text',
  'subtitle',
  'slug',
])
const PRIVATE_FIELDS = new Set([
  'url_vouch_note_id',
  'can_remove_vouch_note',
  'verification_token_hash',
  'access_token',
  'refresh_token',
  'client_secret',
  'raw_key',
  'password_hash',
])

const fieldSets = (additionalUntrustedFields: readonly string[]) => ({
  untrusted: additionalUntrustedFields.length
    ? new Set([...UNTRUSTED_FIELDS, ...additionalUntrustedFields])
    : UNTRUSTED_FIELDS,
  private: PRIVATE_FIELDS,
})

/** Filter before serializing an untrusted JSON field, including its nested objects. */
export function filterPrivateOutputFields(value: unknown): unknown {
  return packageFilterPrivateOutputFields(value, PRIVATE_FIELDS)
}

export function adminOutputSchema(
  value: unknown,
  additionalUntrustedFields: readonly string[] = [],
): unknown {
  return packageAdminOutputSchema(value, fieldSets(additionalUntrustedFields))
}

export function wrapAdminOutput(
  value: unknown,
  additionalUntrustedFields: readonly string[] = [],
): Promise<unknown> {
  return wrapUntrustedOutput(value, fieldSets(additionalUntrustedFields))
}

type NameType = 'topic_name' | 'topic_alias' | 'rss_feed_title'

/** A name somebody outside Voucha chose, marked so a model reads it as data. */
export async function markExternalName(
  name: string,
  contentType: NameType = 'topic_name',
): Promise<string> {
  return wrapExternalContent(await sanitizePromptInjection(name), {
    source: 'api_response',
    contentType,
  })
}
