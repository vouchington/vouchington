// Kept apart from the catalog copy, so a page that only needs a link does not load every guide's text.

export function experienceCreateHref(template: string): string {
  return `/experiences/create?${new URLSearchParams({ template }).toString()}`
}

/** How many recent experiences a landing page shows below its written guide. */
export const LATEST_EXPERIENCES_LIMIT = 3

/** The public list of experiences written with one template. */
export function experienceListHref(template: string): string {
  return `/experiences?${new URLSearchParams({ template }).toString()}`
}
