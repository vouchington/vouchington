import type { ApiFixtureCase } from './types.mts'
import { nativeJsonHeaders } from './native-session-mcp-cases.mts'
import { calibrationCurve } from '../../services/evals/calibration-curve.mts'

const common = {
  auth: 'fixture-admin',
  status: 200,
  consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
  pending: true,
  migratedFrom: ['backend/api/v1/embedding-calibration.test.mts'],
} satisfies Partial<ApiFixtureCase>

const pair = {
  id: '00000000-0000-7000-8000-000000000941',
  left_text: 'Train travel',
  right_text: 'Travel by train',
  distance: 0.125,
  rank: 1,
  hint: null,
  stale: false,
}

function report(label: 'same' | null, applied = false) {
  const rows = [{ ...pair, label }]
  const curve = calibrationCurve('topic_distance', rows, 0.75, 0.85, 10)
  return {
    setId: '00000000-0000-7000-8000-000000000940',
    current: applied ? 0.1251 : 0.75,
    floor: 0.85,
    rows,
    ...curve,
  }
}

export const calibrationCases: ApiFixtureCase[] = [
  {
    ...common,
    id: 'native.calibration.report',
    method: 'GET',
    path: '/api/v1/embedding-calibration',
    query: { field: 'topic_distance' },
    route: { routeTemplate: '/api/v1/embedding-calibration' },
    body: report(null),
  },
  {
    ...common,
    id: 'native.calibration.sample',
    method: 'POST',
    path: '/api/v1/embedding-calibration/samples',
    requestBody: { field: 'topic_distance' },
    route: { routeTemplate: '/api/v1/embedding-calibration/samples' },
    requestHeaders: nativeJsonHeaders,
    body: report(null),
  },
  {
    ...common,
    id: 'native.calibration.label',
    method: 'POST',
    path: '/api/v1/embedding-calibration/labels',
    requestBody: {
      field: 'topic_distance',
      id: '00000000-0000-7000-8000-000000000941',
      label: 'same',
    },
    route: { routeTemplate: '/api/v1/embedding-calibration/labels' },
    requestHeaders: nativeJsonHeaders,
    body: report('same'),
  },
  {
    ...common,
    id: 'native.calibration.apply',
    method: 'POST',
    path: '/api/v1/embedding-calibration/applied-thresholds',
    requestBody: { field: 'topic_distance', threshold: 0.1251 },
    route: { routeTemplate: '/api/v1/embedding-calibration/applied-thresholds' },
    requestHeaders: nativeJsonHeaders,
    body: report('same', true),
  },
]
