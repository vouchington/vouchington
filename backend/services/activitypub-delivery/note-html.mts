import { escapeHtml } from '@ts-shared/utils/html'
import type { PublishedNote } from './types.mts'

/** Title, excerpt and a link back. Replies are not accepted from other servers, so the link says so. */
export function buildNoteHtml(note: Pick<PublishedNote, 'title' | 'excerpt' | 'url'>): string {
  return [
    ...(note.title ? [`<p><strong>${escapeHtml(note.title)}</strong></p>`] : []),
    ...(note.excerpt ? [`<p>${escapeHtml(note.excerpt)}</p>`] : []),
    `<p><a href="${escapeHtml(note.url)}">Reply on Vouchington</a></p>`,
  ].join('')
}
