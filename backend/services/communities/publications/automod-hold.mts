/**
 * Why a post waiting for approval was held: the automod rule, or null for the rule once it is
 * hard-deleted. Rules have no name, so the start of the rule text identifies one.
 */
export type CommunityAutomodHold = { rule_id: string | null; rule_text: string | null }
