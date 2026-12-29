'use client'

import {
  createContext,
  use,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type RefObject,
} from 'react'

export interface ReplyEditor {
  parentId: string
  focus: () => void
  insertQuote: (quote: string) => void
}

// Each tree has at most one nested editor. The root composer sits outside this provider.
export const ActiveReplyEditor = createContext<RefObject<ReplyEditor | null> | null>(null)

export const ReplyPostingChange = createContext<((posting: boolean) => void) | null>(null)

export function useReplyQuote(
  parentId: string,
  isSubmitting: boolean,
  setMarkdown: React.Dispatch<React.SetStateAction<string>>,
  setShowPreview: (show: boolean) => void,
) {
  const editor = use(ActiveReplyEditor)
  const onPostingChange = use(ReplyPostingChange)
  useLayoutEffect(() => {
    if (!isSubmitting || !onPostingChange) return
    onPostingChange(true)
    return () => onPostingChange(false)
  }, [isSubmitting, onPostingChange])
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const focusRequested = useRef(false)
  useImperativeHandle(
    editor,
    () => ({
      parentId,
      focus: () => textareaRef.current?.focus(),
      insertQuote(quote: string) {
        if (isSubmitting) return
        // An unchanged draft won't trigger a layout effect. Preview remounts the textarea.
        focusRequested.current = !textareaRef.current
        textareaRef.current?.focus()
        setShowPreview(false)
        setMarkdown(draft => (draft.includes(quote) ? draft : quote + draft))
      },
    }),
    [parentId, isSubmitting, setShowPreview, setMarkdown],
  )
  useLayoutEffect(() => {
    if (!focusRequested.current) return
    focusRequested.current = false
    textareaRef.current?.focus()
  })
  return textareaRef
}
