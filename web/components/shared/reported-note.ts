/** A sender's note the reader received, or a public note on a vouched link. */
export interface ReportedNote {
  /** For a sender's note: id of the notification or feed entry that shows it. */
  deliveryId?: string
  /** For a note on a vouched link: id of that note. */
  vouchNoteId?: string
  text: string
}

/** A shared feed entry's note; the entry's own id is the delivery that carried it. */
export function reportedNoteOf(result: { id: string; note?: string }): ReportedNote | undefined {
  return result.note ? { deliveryId: result.id, text: result.note } : undefined
}
