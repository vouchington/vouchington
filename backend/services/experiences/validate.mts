import * as AjvModule from 'ajv'
import * as addFormatsModule from 'ajv-formats'
import { createCodedError } from '@vouchington/sentry'
import {
  STRUCTURED_DATA_FIELD_REQUIRED,
  STRUCTURED_DATA_INVALID,
} from '@modules/on-error/error-codes'

type AjvConstructor = typeof AjvModule.Ajv
type AddFormats = (ajv: InstanceType<AjvConstructor>) => InstanceType<AjvConstructor>

const AjvCtor = (AjvModule.default ?? AjvModule) as unknown as AjvConstructor
const addFormats = (addFormatsModule.default ?? addFormatsModule) as unknown as AddFormats

// Compile schemas once at module load — validation is synchronous after this.
export const ajv = new AjvCtor({ allErrors: false })
addFormats(ajv)

type StructuredDataFieldError = Error & { code: string; field?: string; status: number }

/**
 * Turns the first schema failure into a coded 422 that names the field (`result`,
 * `stated_income_range.minimum`), so clients show their own copy instead of the validator text.
 */
export function structuredDataSchemaError(errors: typeof ajv.errors): StructuredDataFieldError {
  const err = errors?.[0]
  if (!err) return createCodedError(422, 'structured_data is invalid', STRUCTURED_DATA_INVALID)
  const segments = err.instancePath.split('/').filter(Boolean)
  const params = err.params as { missingProperty?: string; additionalProperty?: string }
  const extra = params.missingProperty ?? params.additionalProperty
  const parent = segments.join('.')
  const field = extra ? [...segments, extra].join('.') : parent
  const message = `${parent ? `structured_data.${parent}` : 'structured_data'} ${err.message ?? 'is invalid'}`
  const error = createCodedError(
    422,
    message,
    err.keyword === 'required' ? STRUCTURED_DATA_FIELD_REQUIRED : STRUCTURED_DATA_INVALID,
  ) as StructuredDataFieldError
  if (field) error.field = field
  return error
}
