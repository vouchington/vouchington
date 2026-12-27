import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import { createRef } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ContentEditor } from '../content-editor'

function renderEditor(contentLocked: boolean) {
  render(
    <ContentEditor
      activeTab='write'
      contentLocked={contentLocked}
      language={null}
      markdown='too long'
      markdownLimit={{ max: 3, isTooLong: !contentLocked }}
      postType='discussion'
      previewHtml=''
      previewLoading={false}
      reviewCharCount={0}
      reviewSentenceCount={0}
      reviewWordCount={0}
      setActiveTab={() => undefined}
      setMarkdown={() => undefined}
      textareaRef={createRef<HTMLTextAreaElement>()}
    />,
  )
}

describe('ContentEditor text limit', () => {
  it('warns when the text is too long', () => {
    renderEditor(false)
    expect(screen.getByText('Use 3 characters or fewer.')).toBeVisible()
  })

  it('does not warn about saved text the author can no longer change', () => {
    renderEditor(true)
    expect(screen.getByRole('textbox')).toBeDisabled()
    expect(screen.queryByText('Use 3 characters or fewer.')).toBeNull()
  })
})
