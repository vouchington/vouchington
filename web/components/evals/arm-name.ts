import type { Translator } from '@ts-shared/ui-messages'

/** A run scores the prompt under test first; a second prompt is what it is compared with. */
export function armName(t: Translator, index: number, count: number, model: string | undefined) {
  if (count < 2) return model ?? ''
  const role = index === 0 ? t('evals.testedPrompt') : t('evals.comparisonPrompt')
  return `${role} · ${model ?? ''}`
}
