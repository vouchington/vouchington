import type { TopicRecommendationPost } from '@services/topic-recommendations'
import {
  projectPublicTopicRecommendation,
  type PublicTopicRecommendationPost,
} from '@services/topic-recommendations/public-projection'
import { sanitizeTitle, wrapExternalText } from '@vouchington/mcp-server/untrusted'

const SOURCE = 'topic_recommendation'

/** Text the documented post types as a required string: an empty value stays empty, never null. */
async function fencedText(text: string, contentType: string): Promise<string> {
  return (await wrapExternalText(text, SOURCE, contentType)) ?? ''
}

/**
 * One recommendation as an MCP client receives it. Every retained free-text field is sanitized;
 * Markdown and review messages are also fenced because an administrator may have edited them.
 */
export async function projectMcpRecommendation(
  post: TopicRecommendationPost,
): Promise<PublicTopicRecommendationPost> {
  const publicPost = projectPublicTopicRecommendation(post)
  const extension = publicPost.topic_recommendation
  const [title, markdown, topicTitle, topicMarkdown, aliases, rejectionReason, approvalError] =
    await Promise.all([
      sanitizeTitle(publicPost.title),
      fencedText(publicPost.markdown, 'markdown'),
      sanitizeTitle(extension.topic_title),
      wrapExternalText(extension.topic_markdown, SOURCE, 'topic_markdown'),
      Promise.all(extension.aliases.map(sanitizeTitle)),
      wrapExternalText(extension.rejection_reason, SOURCE, 'rejection_reason'),
      wrapExternalText(extension.approval_error_message, SOURCE, 'approval_error_message'),
    ])
  return {
    ...publicPost,
    title,
    markdown,
    topic_recommendation: {
      ...extension,
      topic_title: topicTitle,
      topic_markdown: topicMarkdown,
      aliases,
      rejection_reason: rejectionReason,
      approval_error_message: approvalError,
    },
  }
}
