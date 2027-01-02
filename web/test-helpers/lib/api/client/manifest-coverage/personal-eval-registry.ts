import { nativeRequestHeaders } from './non-web-auth-and-fediverse-registry'
import type { ManifestEndpoint } from './endpoint-registry'

const path = '/api/v1/communities/test-community/personal-evals'
const setId = '00000000-0000-7000-8000-000000009102'
const keyId = '00000000-0000-7000-8000-000000009101'
const account = '/api/v1/my/eval-provider-keys'

export const personalEvalEndpoints: Record<string, ManifestEndpoint> = {
  'native.personal-evals.options': { method: 'GET', path },
  'native.personal-evals.older': { method: 'GET', path, query: { before: setId } },
  'native.personal-evals.cases': { method: 'GET', path: `/api/v1/evals/${setId}/cases` },
  'native.personal-evals.save-key': {
    method: 'PUT',
    path,
    requestHeaders: nativeRequestHeaders,
    requestBody: { provider: 'openai', api_key: 'fixture-only-demo' },
  },
  'native.personal-evals.create-suite': {
    method: 'POST',
    path: `${path}/suites`,
    requestHeaders: nativeRequestHeaders,
    requestBody: {
      rule: 'Mentions train travel',
      text: 'The train leaves at nine.',
      matches: true,
      automod_action: 'record_only',
    },
  },
  'native.personal-evals.run': {
    method: 'POST',
    path,
    requestHeaders: nativeRequestHeaders,
    requestBody: { set_id: setId, key_id: keyId },
  },
  'native.personal-evals.my-keys': { method: 'GET', path: account },
  'native.personal-evals.remove-key': { method: 'DELETE', path: `${account}/${keyId}` },
}
