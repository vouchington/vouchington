import { describe, expect, it } from 'vitest'
import { getPostHashtagOccurrences } from './hashtag-occurrences.mts'

describe('getPostHashtagOccurrences fenced Markdown boundaries', () => {
  it('does not extract hashtags from tilde or open-ended fenced code blocks', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: [
          '#visible',
          '~~~typescript',
          'const tag = "#hidden-tilde"',
          '~~~~',
          '#also-visible',
          '```',
          '#hidden-through-eof',
        ].join('\n'),
      }),
    ).toEqual([
      { key: 'visible', authored: '#visible', source: 'markdown' },
      { key: 'also-visible', authored: '#also-visible', source: 'markdown' },
    ])
  })

  it('does not treat a backtick fence with a backtick in its info string as code', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: ['```typescript`', '#visible', '~~~typescript`', '#hidden', '~~~'].join('\n'),
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('does not extract hashtags from tilde fences nested inside list items', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: ['- ~~~', '  #hidden', '  ~~~', '#visible'].join('\n'),
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('does not extract hashtags from fences in nested list and blockquote containers', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: [
          '- > ~~~',
          '  > #hidden-unordered',
          '  > ~~~',
          '',
          '> 1. > ```',
          '>    > #hidden-ordered',
          '>    > ```',
          '#visible',
        ].join('\n'),
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('accepts flexible blockquote spacing on a fenced block closing line', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: ['>  ~~~', '> #hidden', '> ~~~', '> #visible'].join('\n'),
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('does not extract hashtags from fenced code inside nested blockquotes', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: [
          '> > ~~~typescript',
          '> > const tag = "#hidden"',
          '> > ~~~',
          '',
          '#visible',
        ].join('\n'),
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('ends an unclosed fenced block when its blockquote ends', async () => {
    expect(
      await getPostHashtagOccurrences({ markdown: '> ```\n> #hidden\noutside #visible' }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('stops an unclosed fenced block when its list container ends', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: ['- ```typescript', '  #hidden', '#visible'].join('\n'),
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('does not close an inline code span from within a longer backtick run', async () => {
    expect(await getPostHashtagOccurrences({ markdown: '`#visible`` #also-visible' })).toEqual([
      { key: 'visible', authored: '#visible', source: 'markdown' },
      { key: 'also-visible', authored: '#also-visible', source: 'markdown' },
    ])
  })
})
