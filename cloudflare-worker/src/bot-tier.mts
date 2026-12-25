import { createBotTierClassifier } from '@vouchington/edge'
import { isbot } from 'isbot'
import { AI_CRAWLERS } from './ai-crawlers.mts'

export type BotTier = 'known' | 'unknown'

// Substrings that identify known, useful bots.
// A bot is 'known' when its User-Agent contains one, ignoring case, and Cloudflare has verified it.
// A User-Agent alone can be faked, so an unverified match stays 'unknown'.
const KNOWN_BOT_UA_SUBSTRINGS: string[] = [
  // Search engines
  'Googlebot',
  'Google-InspectionTool',
  'Storebot-Google',
  'GoogleOther',
  'msnbot',
  'YandexBot',
  'Baiduspider',
  'DuckDuckBot',
  'Slurp',
  'ia_archiver',
  ...AI_CRAWLERS,
  // Social previewers
  'facebookexternalhit',
  'Twitterbot',
  'LinkedInBot',
  'Slackbot',
  'Discordbot',
  'WhatsApp',
  'TelegramBot',
  // Monitoring
  'UptimeRobot',
  'Pingdom',
  'Site24x7',
  'StatusCake',
  'BetterUptime',
]

export const getBotTier = createBotTierClassifier<'known', 'unknown'>({
  isBot: isbot,
  knownUserAgentSubstrings: KNOWN_BOT_UA_SUBSTRINGS,
  knownTier: 'known',
  unknownTier: 'unknown',
})
