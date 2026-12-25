export const NAVIGATION_TIMEOUT_MS = 30_000
export const CSR_HYDRATION_WAIT_MS = 5_000
// The rendered text stands in for the Markdown of a page whose HTML is over the package's size
// limit or refused by the parser.
export const MAX_TEXT_BYTES = 1024 * 1024
// DOM nodes plus characters the page script may visit. The package's 4 Mi default stops the walk on a
// page over its 4 MiB HTML limit, so that page has no text either. 12 Mi reaches pages of about 10 MiB.
export const MAX_TRAVERSAL_WORK = 12 * 1024 * 1024
