import type { ExperienceTemplateKey } from './types.mts'
import { EXPERIENCE_TEMPLATE_KEYS } from '@ts-shared/experiences'

const VALID_VERTICALS = new Set(EXPERIENCE_TEMPLATE_KEYS.map(o => o.value))

export function isValidVertical(v: unknown): v is ExperienceTemplateKey {
  return typeof v === 'string' && VALID_VERTICALS.has(v)
}
