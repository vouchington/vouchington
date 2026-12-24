import { describe, expect, it } from 'vitest'
import { buildNoteHtml } from './note-html.mts'

describe('buildNoteHtml', () => {
  it('escapes what the member wrote and links back for replies', () => {
    expect(
      buildNoteHtml({
        title: 'Is <b>this</b> card worth it?',
        excerpt: 'Fees & "perks"',
        url: 'https://voucha.ai/discussion/card',
      }),
    ).toBe(
      '<p><strong>Is &lt;b&gt;this&lt;/b&gt; card worth it?</strong></p>' +
        '<p>Fees &amp; &quot;perks&quot;</p>' +
        '<p><a href="https://voucha.ai/discussion/card">Reply on Vouchington</a></p>',
    )
  })

  it('leaves out an empty title or excerpt', () => {
    expect(buildNoteHtml({ title: '', excerpt: '', url: 'https://voucha.ai/link/a' })).toBe(
      '<p><a href="https://voucha.ai/link/a">Reply on Vouchington</a></p>',
    )
  })
})
