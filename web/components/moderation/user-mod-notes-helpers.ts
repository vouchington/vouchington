import type { Translator } from '@ts-shared/ui-messages'
import type { UserModNote, UserModerationContext } from '@/types/api-responses'

export type PanelState =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; context: UserModerationContext; notes: UserModNote[] }

export type PanelAction =
  | { type: 'loaded'; context: UserModerationContext; notes: UserModNote[] }
  | { type: 'error' }
  | { type: 'add'; note: UserModNote }
  | { type: 'remove'; noteId: string }

export function panelReducer(state: PanelState, action: PanelAction): PanelState {
  if (action.type === 'loaded')
    return { status: 'ready', context: action.context, notes: action.notes }
  if (action.type === 'error') return { status: 'error' }
  if (action.type === 'add' && state.status === 'ready')
    return { ...state, notes: [action.note, ...state.notes] }
  if (action.type === 'remove' && state.status === 'ready')
    return { ...state, notes: state.notes.filter(n => n.id !== action.noteId) }
  return state
}

export function fmtAge(ms: number, uiLocale: string, t: Translator): string {
  const days = Math.floor(ms / 86_400_000)
  if (days < 1) return t('shared.lessThanADay')
  const [value, unit] =
    days < 30
      ? [days, 'day']
      : days < 365
        ? [Math.floor(days / 30), 'month']
        : [Math.floor(days / 365), 'year']
  return new Intl.NumberFormat(uiLocale, { style: 'unit', unit, unitDisplay: 'long' }).format(value)
}
