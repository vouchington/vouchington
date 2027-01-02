import { describe, expect, it } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { parseTranscript } from '../media-transcript-parse.mts'
import { getImagesWorkLimit, imagesWorkConfig } from '../work-limits.mts'

describe('transcript parsing', () => {
  it('accepts an empty segment list', () => {
    expect(
      parseTranscript(
        {
          candidates: [{ content: { parts: [{ text: '{"segments":[]}' }] } }],
        },
        4000,
      ),
    ).toEqual([])
  })

  it('keeps speech and on-screen segments', () => {
    expect(
      parseTranscript(
        {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '{"segments":[{"start_ms":0,"end_ms":400,"kind":"speech","text":"hello"},{"start_ms":400,"end_ms":800,"kind":"onscreen","text":"title"}]}',
                  },
                ],
              },
            },
          ],
        },
        4000,
      ),
    ).toEqual([
      { start_ms: 0, end_ms: 400, kind: 'speech', text: 'hello' },
      { start_ms: 400, end_ms: 800, kind: 'onscreen', text: 'title' },
    ])
  })

  it('rejects a response with no transcript text', () => {
    expect(() => parseTranscript({ candidates: [] }, 4000)).toThrow('Invalid transcript')
  })

  it('rejects a payload with no segment list', () => {
    expect(() =>
      parseTranscript(
        {
          candidates: [{ content: { parts: [{ text: '{"segments":null}' }] } }],
        },
        4000,
      ),
    ).toThrow('Invalid transcript')
  })

  it('rejects more segments than the stored limit', () => {
    const restore = overrideDynamicConfigFieldsForTest(imagesWorkConfig, {
      media_transcript_segments: 2,
    })
    try {
      const segments = Array.from({ length: 3 }, () => ({
        start_ms: 0,
        end_ms: 1,
        kind: 'speech',
        text: 'a',
      }))
      expect(() =>
        parseTranscript(
          {
            candidates: [{ content: { parts: [{ text: JSON.stringify({ segments }) }] } }],
          },
          getImagesWorkLimit('media_transcript_segments'),
        ),
      ).toThrow('Invalid transcript')
    } finally {
      restore()
    }
  })

  it('rejects a segment that is not an object', () => {
    expect(() =>
      parseTranscript(
        {
          candidates: [{ content: { parts: [{ text: '{"segments":[null]}' }] } }],
        },
        4000,
      ),
    ).toThrow('Invalid transcript')
  })

  it('rejects a segment with an invalid time, kind, or text', () => {
    const bad = [
      { start_ms: -1, end_ms: 1, kind: 'speech', text: 'a' },
      { start_ms: 2, end_ms: 1, kind: 'speech', text: 'a' },
      { start_ms: 0, end_ms: 1, kind: 'caption', text: 'a' },
      { start_ms: 0, end_ms: 1, kind: 'speech', text: 1 },
      { start_ms: 0, end_ms: 1, kind: 'speech', text: 'a'.repeat(2001) },
    ]
    for (const segment of bad) {
      expect(() =>
        parseTranscript(
          {
            candidates: [
              { content: { parts: [{ text: JSON.stringify({ segments: [segment] }) }] } },
            ],
          },
          4000,
        ),
      ).toThrow('Invalid transcript')
    }
  })
})
