import type { UserModNote } from '@/types/api-responses'
import { describe, it, expect } from 'vitest'
import { makeContext, makeNote } from '@/test-helpers/components/moderation/mod-note-fixtures'
import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages, esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { fmtAge, panelReducer } from './user-mod-notes-helpers'
describe('fmtAge', () => {
  const day = 86_400_000

  it.each([
    [0, 'less than a day', 'menos de un día'],
    [1, '1 day', '1 día'],
    [2, '2 days', '2 días'],
    [360, '12 months', '12 meses'],
    [365, '1 year', '1 año'],
    [730, '2 years', '2 años'],
  ])('writes an age of %i days in the language of the interface', (days, english, spanish) => {
    expect(fmtAge(days * day, 'en', createTranslator('en', enMessages))).toBe(english)
    expect(fmtAge(days * day, 'es', createTranslator('es', esMessages))).toBe(spanish)
  })
})

describe('panelReducer', () => {
  it('transitions loading to ready on "loaded" action', () => {
    const context = makeContext()
    const notes: UserModNote[] = []
    const next = panelReducer({ status: 'loading' }, { type: 'loaded', context, notes })
    expect(next).toEqual({ status: 'ready', context, notes })
  })

  it('transitions loading to error on "error" action', () => {
    const next = panelReducer({ status: 'loading' }, { type: 'error' })
    expect(next).toEqual({ status: 'error' })
  })

  it('prepends a note on "add" action when ready', () => {
    const context = makeContext()
    const existing = makeNote({ id: 'note-old', body: 'Old note' })
    const newNote = makeNote({ id: 'note-new', body: 'New note' })
    const state = { status: 'ready' as const, context, notes: [existing] }
    const next = panelReducer(state, { type: 'add', note: newNote })
    expect(next).toEqual({ status: 'ready', context, notes: [newNote, existing] })
  })

  it('removes a note by id on "remove" action when ready', () => {
    const context = makeContext()
    const note1 = makeNote({ id: 'note-1', body: 'Note 1' })
    const note2 = makeNote({ id: 'note-2', body: 'Note 2' })
    const state = { status: 'ready' as const, context, notes: [note1, note2] }
    const next = panelReducer(state, { type: 'remove', noteId: 'note-1' })
    expect(next).toEqual({ status: 'ready', context, notes: [note2] })
  })

  it('ignores "add" action when not ready', () => {
    const state = { status: 'loading' as const }
    const note = makeNote()
    const next = panelReducer(state, { type: 'add', note })
    expect(next).toEqual({ status: 'loading' })
  })
})
