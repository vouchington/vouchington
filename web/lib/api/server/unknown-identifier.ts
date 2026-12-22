/**
 * For a read by the id, slug or name in the page's address. The API answers 422 when that value
 * cannot be an identifier; for the visitor it is the same as one that does not exist.
 */
export const UNKNOWN_IDENTIFIER = { nullStatusCodes: [404, 422] }
