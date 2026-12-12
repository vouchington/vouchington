/**
 * Safe test user age (8 days) for passing the 7-day contribution gate with a 1-day buffer.
 * Use this when creating test users that need to vote or post.
 */
export const CONTRIBUTING_USER_AGE_MS = 8 * 24 * 60 * 60 * 1000
