import onError from '@modules/on-error'

/** A section the document can go without. A failed read is reported and leaves the section out. */
export async function optionalSection(section: Promise<string[]>): Promise<string[]> {
  try {
    return await section
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    return []
  }
}
