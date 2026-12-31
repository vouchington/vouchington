import type { SomeDraft } from '@/hooks/use-row-drafts'
import { majorUnitsInputValue } from '@/lib/money'
import type { PointValuation } from '@/types/my'
import {
  MAX_POINT_VALUE_MICROUNITS,
  parseMajorUnitsToScaledMoney,
  type CurrencyCode,
  type ScaledMoney,
} from '@ts-shared/money'
import { normalizeLocalizedMajorUnitDraft } from '@vouchington/utils/money-format'

export type PointValuationEditForm = {
  value_per_point: string
  currency: CurrencyCode
  note: string
}

export const emptyPointValuationEditForm: PointValuationEditForm = {
  value_per_point: '',
  currency: 'usd',
  note: '',
}

export function pointValuationEditForm(
  valuation: PointValuation,
  locale: string,
): PointValuationEditForm {
  return {
    value_per_point: majorUnitsInputValue(valuation.value_per_point, locale),
    currency: valuation.value_per_point.currency,
    note: valuation.note ?? '',
  }
}

/** Whether a kept draft holds typed text that its valuation does not. */
export function hasTypedValuationDraft(
  some: SomeDraft<PointValuationEditForm>,
  valuations: PointValuation[],
  locale: string,
) {
  return some((id, draft) => {
    const valuation = valuations.find(item => item.id === id)
    if (!valuation) return false
    const saved = pointValuationEditForm(valuation, locale)
    return draft.note !== saved.note || draft.value_per_point !== saved.value_per_point
  })
}

export function parsePointValuationInput(
  value: string,
  currency: CurrencyCode,
  locale: string,
): ScaledMoney {
  const parsed = parseMajorUnitsToScaledMoney(
    normalizeLocalizedMajorUnitDraft(value, locale),
    currency,
  )
  if (parsed.amount > MAX_POINT_VALUE_MICROUNITS) {
    throw new RangeError('Point valuation exceeds the supported maximum')
  }
  return parsed
}

export function pointValuationUpdatePayload(
  original: PointValuation | undefined,
  valuePerPoint: ScaledMoney,
  note: string | null,
  retry?: ReadonlySet<string>,
): { value_per_point?: ScaledMoney; note?: string | null } {
  const payload: { value_per_point?: ScaledMoney; note?: string | null } = {}
  if (
    !original ||
    retry?.has('value_per_point') ||
    valuePerPoint.amount !== original.value_per_point.amount ||
    valuePerPoint.currency !== original.value_per_point.currency
  ) {
    payload.value_per_point = valuePerPoint
  }
  if (!original || retry?.has('note') || note !== original.note) payload.note = note
  return payload
}
