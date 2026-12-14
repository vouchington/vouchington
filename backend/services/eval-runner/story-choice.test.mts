import { describe, expect, it } from 'vitest'
import type { EvalSnapshot } from './render.mts'
import { gradeStoryChoice, prepareStoryChoiceRequest } from './story-choice.mts'

const snapshot: EvalSnapshot = {
  id: 'case-1',
  grader_kind: 'story_choice',
  input_snapshot: {
    title: 'Company A announces product X',
    body: 'Official announcement details.',
    rss_feed_title: 'Tech Wire',
    published_at: '2026-06-01T12:00:00.000Z',
  },
  expected_labels: ['story:s1'],
  candidate_snapshot: [
    {
      key: 'story:s1',
      title: 'Product X launch coverage',
      body: 'Initial report on launch.',
      candidateKind: 'story',
      storyId: 's1',
      feedTitle: 'Daily News',
      publishedAt: '2026-06-01T10:00:00.000Z',
    },
    {
      key: 'rss_feed_item:i2',
      title: 'Product Y rumor',
      body: 'Unrelated rumor.',
      candidateKind: 'rss_feed_item',
      feedTitle: 'Rumor Mill',
      publishedAt: '2026-06-01T09:00:00.000Z',
    },
  ],
}

describe('story choice eval grader', () => {
  it('grades candidate matches, exact boundary equality, below-threshold none, and wrong picks', () => {
    expect(
      gradeStoryChoice(
        snapshot,
        {
          scores: [
            { key: 'story:s1', probability: 0.65 },
            { key: 'rss_feed_item:i2', probability: 0.1 },
            { key: 'none', probability: 0.25 },
          ],
        },
        0.65,
      ),
    ).toEqual({
      candidate_scores: { 'story:s1': 0.65, 'rss_feed_item:i2': 0.1 },
      passed: true,
      detail: {
        kind: 'story_choice',
        threshold: 0.65,
        chosen: 'story:s1',
        expected: 'story:s1',
        none_probability: 0.25,
      },
    })

    // Below lower threshold resolves to 'none', failing an expected story case.
    expect(
      gradeStoryChoice(
        snapshot,
        {
          scores: [
            { key: 'story:s1', probability: 0.64 },
            { key: 'rss_feed_item:i2', probability: 0.06 },
            { key: 'none', probability: 0.3 },
          ],
        },
        0.65,
      ),
    ).toMatchObject({
      passed: false,
      detail: { chosen: 'none', expected: 'story:s1', none_probability: 0.3 },
    })

    // Wrong candidate clearing threshold fails even if expected is below threshold.
    expect(
      gradeStoryChoice(
        snapshot,
        {
          scores: [
            { key: 'story:s1', probability: 0.1 },
            { key: 'rss_feed_item:i2', probability: 0.8 },
            { key: 'none', probability: 0.1 },
          ],
        },
        0.65,
      ),
    ).toMatchObject({
      passed: false,
      detail: { chosen: 'rss_feed_item:i2', expected: 'story:s1' },
    })
  })

  it('grades none cases accurately including when a bound candidate leads below the lower bound', () => {
    const noneSnapshot = { ...snapshot, expected_labels: ['none'] }
    // Bound candidate (0.60) beats none (0.35), but stays under lower threshold (0.65), so 'none' wins.
    expect(
      gradeStoryChoice(
        noneSnapshot,
        {
          scores: [
            { key: 'story:s1', probability: 0.6 },
            { key: 'rss_feed_item:i2', probability: 0.05 },
            { key: 'none', probability: 0.35 },
          ],
        },
        0.65,
      ),
    ).toMatchObject({
      passed: true,
      detail: { chosen: 'none', expected: 'none', none_probability: 0.35 },
    })

    // Bound candidate clearing lower threshold fails a 'none' case.
    expect(
      gradeStoryChoice(
        noneSnapshot,
        {
          scores: [
            { key: 'story:s1', probability: 0.7 },
            { key: 'rss_feed_item:i2', probability: 0.05 },
            { key: 'none', probability: 0.25 },
          ],
        },
        0.65,
      ),
    ).toMatchObject({
      passed: false,
      detail: { chosen: 'story:s1', expected: 'none' },
    })
  })

  it('breaks ties lexicographically by candidate key and rejects invalid outputs', () => {
    expect(
      gradeStoryChoice(
        { ...snapshot, expected_labels: ['rss_feed_item:i2'] },
        {
          scores: [
            { key: 'story:s1', probability: 0.5 },
            { key: 'rss_feed_item:i2', probability: 0.5 },
            { key: 'none', probability: 0 },
          ],
        },
        0.5,
      ),
    ).toMatchObject({ passed: true, detail: { chosen: 'rss_feed_item:i2' } })

    for (const invalid of [
      null,
      {},
      {
        scores: [
          { key: 'story:s1', probability: 0.9 },
          { key: 'none', probability: 0.1 },
        ],
      },
      {
        scores: [
          { key: 'story:s1', probability: 0.9 },
          { key: 'rss_feed_item:i2', probability: 0.1 },
        ],
      },
      {
        scores: [
          { key: 'story:s1', probability: 0.5 },
          { key: 'story:s1', probability: 0.2 },
          { key: 'rss_feed_item:i2', probability: 0.2 },
          { key: 'none', probability: 0.1 },
        ],
      },
      {
        scores: [
          { key: 'story:s1', probability: 1.5 },
          { key: 'rss_feed_item:i2', probability: 0 },
          { key: 'none', probability: 0 },
        ],
      },
      {
        scores: [
          { key: 'story:s1', probability: 0.9 },
          { key: 'rss_feed_item:i2', probability: 0.8 },
          { key: 'none', probability: 0.8 },
        ],
      },
      {
        scores: [
          { key: 'story:s1', probability: 0.5 },
          { key: 'rss_feed_item:i2', probability: 0.1 },
          { key: 'none', probability: 0.1 },
        ],
      },
      {
        scores: [
          { key: 'story:s1', probability: 0.6 },
          { key: 'rss_feed_item:i2', probability: 0.03 },
          { key: 'none', probability: 0.35 },
        ],
      },
      {
        scores: [
          { key: 'story:s1', probability: 0.5 },
          { key: 'rss_feed_item:i2', probability: 0.5 },
          { key: 'none', probability: 0.02 },
        ],
      },
      {
        scores: [{ key: 'story:s1', probability: 'bad' }],
      },
      {
        scores: [
          { key: 'none', probability: 0.5 },
          { key: 'none', probability: 0.5 },
        ],
      },
    ]) {
      expect(() => gradeStoryChoice(snapshot, invalid, 0.65)).toThrow(Error)
    }
    const validScores = {
      scores: [
        { key: 'story:s1', probability: 0.9 },
        { key: 'rss_feed_item:i2', probability: 0.05 },
        { key: 'none', probability: 0.05 },
      ],
    }
    expect(() => gradeStoryChoice({ ...snapshot, expected_labels: [] }, validScores, 0.65)).toThrow(
      TypeError,
    )
    expect(() =>
      gradeStoryChoice({ ...snapshot, expected_labels: ['story:missing'] }, validScores, 0.65),
    ).toThrow(TypeError)
  })

  it('accepts rounded distributions at the 0.99 and 1.01 tolerance boundaries', () => {
    for (const scores of [
      [
        { key: 'story:s1', probability: 0.6 },
        { key: 'rss_feed_item:i2', probability: 0.04 },
        { key: 'none', probability: 0.35 },
      ],
      [
        { key: 'story:s1', probability: 0.5 },
        { key: 'rss_feed_item:i2', probability: 0.5 },
        { key: 'none', probability: 0.01 },
      ],
    ]) {
      expect(
        gradeStoryChoice(snapshot, { scores }, 0.65).candidate_scores['story:s1'],
      ).toBeGreaterThan(0.4)
    }
  })

  it('rejects missing candidates, invalid candidates, oversized slates, and {{candidate}} placeholders', async () => {
    await expect(prepareStoryChoiceRequest('Pick {{candidate}}', snapshot)).rejects.toThrow(
      TypeError,
    )
    await expect(
      prepareStoryChoiceRequest('Choose a story.', { ...snapshot, candidate_snapshot: [] }),
    ).rejects.toThrow(TypeError)
    await expect(
      prepareStoryChoiceRequest('Choose a story.', {
        ...snapshot,
        candidate_snapshot: [{ key: 'none', title: 'None', body: '' }],
      }),
    ).rejects.toThrow(TypeError)
    await expect(
      prepareStoryChoiceRequest('Choose a story.', {
        ...snapshot,
        candidate_snapshot: Array.from({ length: 700 }, (_, i) => ({
          key: `story:${'a'.repeat(40)}${i}`,
          title: 'Story',
          body: 'Body',
        })),
      }),
    ).rejects.toThrow(RangeError)
  })
})
