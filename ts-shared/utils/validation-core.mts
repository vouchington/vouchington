export const API_KEY_LABEL_MAX_LENGTH = 100

// hostname_crawler_configurations.priority is a signed PostgreSQL integer.
export const CRAWLER_PRIORITY_MIN = -2_147_483_648
export const CRAWLER_PRIORITY_MAX = 2_147_483_647

export const POST_TITLE_MAX_LENGTH = 255

// PostgreSQL char_length counts Unicode code points.
export const codePointLength = (text: string) => Array.from(text).length

export const USERNAME_MIN_LENGTH = 3
export const USERNAME_MAX_LENGTH = 50

export const LANDING_PAGE_TITLE_MAX_LENGTH = 100
export const LANDING_PAGE_SUBTITLE_MAX_LENGTH = 280
export const LANDING_PAGE_SLUG_MAX_LENGTH = 100

export const LIST_NAME_MAX_LENGTH = 255
export const LIST_DESCRIPTION_MAX_LENGTH = 1000

/** Minimum character count for review markdown body. */
export const REVIEW_MIN_CHARACTERS = 150
/** Minimum word count for review markdown body. */
export const REVIEW_MIN_WORDS = 30
/** Minimum sentence count for review markdown body. */
export const REVIEW_MIN_SENTENCES = 3

/** Longest label or handle on a profile link. */
export const PROFILE_LINK_TEXT_MAX_LENGTH = 255

export {
  isEmailAddress,
  isUuid as isUsernameUUID,
  isUuid as isUUID,
} from '@vouchington/utils/validation'
