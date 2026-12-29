import { nativeRequestHeaders } from './non-web-auth-and-fediverse-registry'
import type { ManifestEndpoint } from './endpoint-registry'

export const calibrationEndpoints: Record<string, ManifestEndpoint> = {
  'native.calibration.report': {
    method: 'GET',
    path: '/api/v1/embedding-calibration',
    query: { field: 'topic_distance' },
  },
  'native.calibration.sample': {
    method: 'POST',
    requestHeaders: nativeRequestHeaders,
    path: '/api/v1/embedding-calibration/samples',
    requestBody: { field: 'topic_distance' },
  },
  'native.calibration.label': {
    method: 'POST',
    requestHeaders: nativeRequestHeaders,
    path: '/api/v1/embedding-calibration/labels',
    requestBody: {
      field: 'topic_distance',
      id: '00000000-0000-7000-8000-000000000941',
      label: 'same',
    },
  },
  'native.calibration.apply': {
    method: 'POST',
    requestHeaders: nativeRequestHeaders,
    path: '/api/v1/embedding-calibration/applied-thresholds',
    requestBody: { field: 'topic_distance', threshold: 0.1251 },
  },
}
