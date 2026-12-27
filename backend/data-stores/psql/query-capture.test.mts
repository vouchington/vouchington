import { afterEach, describe, expect, it } from 'vitest'
import { stopTestQueryCapture } from '../../test-helpers/query-capture.mts'
import {
  clearCapturedQueries,
  disableQueryCapture,
  enableQueryCapture,
  getCapturedQueries,
} from './query-capture.mts'
import {
  captureQueryAfterStop,
  captureQueryBeforeStop,
  captureUncloneableValuesQuery,
} from '../../test-helpers/data-stores/psql/query-capture.mts'

describe('stopTestQueryCapture', () => {
  afterEach(() => {
    disableQueryCapture()
    clearCapturedQueries()
  })

  it('stops test capture with a returned snapshot and no residual state', () => {
    enableQueryCapture()
    captureQueryBeforeStop()
    const capturedBeforeStop = getCapturedQueries()
    const stoppedQueries = stopTestQueryCapture()
    expect(stoppedQueries).toEqual([
      expect.objectContaining({ text: '/* capturedBeforeStop */ SELECT $1', values: [1] }),
    ])
    expect(stoppedQueries[0]).not.toBe(capturedBeforeStop[0])
    expect(stoppedQueries[0]?.values).not.toBe(capturedBeforeStop[0]?.values)
    expect(getCapturedQueries()).toEqual([])
    captureQueryAfterStop()
    expect(getCapturedQueries()).toEqual([])
  })

  it('disables and clears capture when snapshot cloning fails', () => {
    const values = new Proxy([1], {
      get(target, property, receiver) {
        if (property === Symbol.iterator) throw new Error('values clone failed')
        return Reflect.get(target, property, receiver)
      },
    })
    enableQueryCapture()
    captureUncloneableValuesQuery(values)
    expect(() => stopTestQueryCapture()).toThrow('values clone failed')
    expect(getCapturedQueries()).toEqual([])
    captureQueryAfterStop()
    expect(getCapturedQueries()).toEqual([])
  })
})
