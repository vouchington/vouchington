/** A sender's note on one of the reader's own notifications or shared feed entries. */
export interface ReportedNote {
  /** Id of the notification or feed entry that shows the note. */
  deliveryId?: string
  vouchNoteId?: string
  text: string
}

/** A shared feed entry's note; the entry's own id is the delivery that carried it. */
export function reportedNoteOf(result: { id: string; note?: string }): ReportedNote | undefined {
  return result.note ? { deliveryId: result.id, text: result.note } : undefined
}
