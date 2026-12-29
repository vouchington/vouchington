import { DISPUTE_RESPONSE_LIMIT } from '@ts-shared/utils/moderation-catalogs'
import { codePointLength } from '@ts-shared/utils/validation-core'
import assert from 'http-assert'

export function checkResponseLength(response: string) {
  assert(codePointLength(response) <= DISPUTE_RESPONSE_LIMIT, 422, 'public_response too long')
}

export function assertPublishableResponse(response: string | null): asserts response is string {
  assert(response && response.trim(), 422, 'public_response is required')
  checkResponseLength(response)
}
