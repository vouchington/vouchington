import type { MessageKey, Translator } from '@ts-shared/ui-messages'

/** The text for a code from the API. An API newer than this build can send a code it lacks. */
export function codeLabel<Code extends string>(
  keys: Record<Code, MessageKey>,
  code: Code,
  t: Translator,
): string {
  const key = (keys as Partial<Record<string, MessageKey>>)[code]
  return t(key ?? 'extracted.appeals.appealRow.unknown_b764cdc0')
}
