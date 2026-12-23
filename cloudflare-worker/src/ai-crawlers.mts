/**
 * AI crawlers and user-triggered AI fetchers that robots.txt welcomes by name. `getBotTier` reads the
 * same list, so a crawler we invite is not rate limited as an unknown bot once Cloudflare verifies it.
 */
export const AI_CRAWLERS: readonly string[] = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'Claude-Web',
  'anthropic-ai',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Google-CloudVertexBot',
  'Bingbot',
  'Applebot',
  'Amazonbot',
  'CCBot',
  'Meta-ExternalAgent',
  'DuckAssistBot',
  'Bytespider',
]
