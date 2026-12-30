import { useEffect, useRef, useState } from 'react'
import type { Post } from '@/types/posts'
import type { ReviewTopicEntry } from '../post-form-sections'
import { syncReviewRatings, type ReviewRatings } from './rating-sync'
import { getInitialReviewTopics } from './initial-state'

export function useReviewTopicState({
  post,
  initialReviewTopic,
}: {
  post?: Post
  initialReviewTopic?: { id: string; name: string }
}) {
  const [reviewTopics, setReviewTopics] = useState<ReviewTopicEntry[]>(() =>
    getInitialReviewTopics({ post, initialReviewTopic }),
  )
  const [savedRatings, setSavedRatings] = useState<ReviewRatings>(() =>
    (post?.review_topic_ratings ?? []).map(({ topic_id, rating, order_index }) => ({
      topic_id,
      rating,
      order_index,
    })),
  )
  // Photos save separately. A photo conflict keeps this draft mounted for another submit.
  async function saveRatings(postId: string) {
    setSavedRatings(await syncReviewRatings(postId, savedRatings, reviewTopics))
  }
  const topicInputRefsRef = useRef<Array<HTMLInputElement | null>>([])
  const pendingFocusIndexRef = useRef<number | null>(null)

  useEffect(() => {
    if (pendingFocusIndexRef.current === null) return
    const idx = pendingFocusIndexRef.current
    pendingFocusIndexRef.current = null
    topicInputRefsRef.current[idx]?.focus()
  }, [reviewTopics.length])

  const handleReviewTopicChange = (index: number, id: string, name: string) => {
    setReviewTopics(prev =>
      prev.map((t, i) => (i === index ? { ...t, topicId: id, topicName: name } : t)),
    )
  }

  const handleReviewRatingChange = (index: number, rating: number) => {
    setReviewTopics(prev => prev.map((t, i) => (i === index ? { ...t, rating } : t)))
  }

  const addReviewTopic = () => {
    pendingFocusIndexRef.current = reviewTopics.length
    setReviewTopics(prev => [
      ...prev,
      { key: crypto.randomUUID(), topicId: '', topicName: '', rating: 0 },
    ])
  }

  const removeReviewTopic = (index: number) => {
    setReviewTopics(prev => prev.filter((_, i) => i !== index))
  }

  const moveReviewTopic = (index: number, direction: -1 | 1) => {
    setReviewTopics(prev => {
      const next = [...prev]
      const target = index + direction
      if (target < 0 || target >= next.length) return prev
      const a = next[target]!
      const b = next[index]!
      next[index] = a
      next[target] = b
      return next
    })
  }

  return {
    addReviewTopic,
    handleReviewRatingChange,
    handleReviewTopicChange,
    moveReviewTopic,
    removeReviewTopic,
    reviewTopics,
    getSubmissionRatings: () => ({ reviewTopics, saveRatings }),
    setTopicInputRef: (index: number, element: HTMLInputElement | null) => {
      topicInputRefsRef.current[index] = element
    },
  }
}
